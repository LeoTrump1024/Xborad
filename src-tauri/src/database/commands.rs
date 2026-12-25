//! Tauri 数据库命令。保留前端已有的 IPC 名称和参数。

use super::connection::extra_cfg;
use super::drivers;
use crate::database::task::{run_db, run_db_with_timeout, EXECUTE_TASK_TIMEOUT};
use crate::database::types::{
    ColumnInfo, ConnectionInfo, ConnectionTestConfig, DatabaseConfig, DumpSqlFileResult,
    RunSqlFileReq, RunSqlFileSummary, SchemaObjects, SqlResult,
};

#[tauri::command]
pub async fn mysql_connect(cfg: DatabaseConfig) -> Result<ConnectionInfo, String> {
    run_db(move || drivers::connect_sync(&cfg)).await
}

#[tauri::command]
pub async fn test_mysql_connection(cfg: DatabaseConfig) -> Result<String, String> {
    run_db(move || drivers::mysql::test_mysql_connection_sync(&cfg)).await
}

#[tauri::command]
pub async fn test_db_connection(cfg: ConnectionTestConfig) -> Result<String, String> {
    match cfg.engine.as_str() {
        "mysql" | "mariadb" => {
            let mysql = DatabaseConfig {
                host: cfg.host,
                port: cfg.port,
                username: cfg.username.unwrap_or_else(|| "root".into()),
                password: cfg.password.unwrap_or_default(),
                database: cfg.database,
                engine: Some(cfg.engine.clone()),
                service: cfg.service,
                tls: cfg.tls,
                ssh_tunnel: cfg.ssh_tunnel,
            };
            test_mysql_connection(mysql).await
        }
        "redis" => {
            crate::redis_mgr::test_redis_connection(crate::redis_mgr::RedisCfg {
                host: cfg.host,
                port: cfg.port,
                password: cfg.password,
                db: cfg.redis_db,
                ssh_tunnel: cfg.ssh_tunnel,
            })
            .await
        }
        "sqlite" => {
            let path = cfg
                .database
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(cfg.host);
            run_db(move || drivers::sqlite::test_sqlite_sync(&path)).await
        }
        "postgres" | "postgresql" | "pg" | "sqlserver" | "mssql" | "oracle" | "mongodb"
        | "mongo" => {
            let config = extra_cfg(cfg);
            run_db(move || drivers::test_sync(&config)).await
        }
        other => Err(format!(
            "当前版本暂不支持连接 {other}。可先保存配置，MySQL / MariaDB / Redis / SQLite / PostgreSQL / SQL Server / Oracle / MongoDB 已可直接连接。"
        )),
    }
}

#[tauri::command]
pub async fn list_databases(cfg: DatabaseConfig) -> Result<Vec<String>, String> {
    run_db(move || drivers::list_databases_sync(&cfg)).await
}

#[tauri::command]
pub async fn list_tables(cfg: DatabaseConfig) -> Result<Vec<String>, String> {
    run_db(move || drivers::list_tables_sync(&cfg)).await
}

#[tauri::command]
pub async fn list_schema_objects(cfg: DatabaseConfig) -> Result<SchemaObjects, String> {
    run_db(move || drivers::list_schema_sync(&cfg)).await
}

#[tauri::command]
pub async fn get_object_ddl(
    cfg: DatabaseConfig,
    kind: String,
    name: String,
) -> Result<String, String> {
    run_db(move || drivers::object_ddl_sync(&cfg, Some(&kind), &name)).await
}

#[tauri::command]
pub async fn list_columns(cfg: DatabaseConfig, table: String) -> Result<Vec<ColumnInfo>, String> {
    run_db(move || drivers::list_columns_sync(&cfg, &table)).await
}

/// Check names, expressions and aliases via COM_STMT_PREPARE. Never execute the statement.
#[tauri::command]
pub async fn validate_mysql_sql(cfg: DatabaseConfig, sql: String) -> Result<(), String> {
    use mysql::prelude::Queryable;
    run_db(move || {
        let engine = super::connection::engine_key(&cfg);
        if !matches!(engine.as_str(), "mysql" | "mariadb") {
            return Err("仅支持 MySQL 和 MariaDB".into());
        }
        let mut conn = super::connection::get_pool(&cfg)?
            .get_conn()
            .map_err(|e| format!("连接数据库失败: {e}"))?;
        let stmt = conn.prep(sql.as_str()).map_err(|e| format!("SQL 预检查失败: {e}"))?;
        conn.close(stmt).map_err(|e| e.to_string())
    }).await
}

#[tauri::command]
pub async fn execute_sql(
    cfg: DatabaseConfig,
    sql: String,
    task_id: Option<String>,
) -> Result<SqlResult, String> {
    super::task::run_query(task_id, cfg, sql).await
}

#[tauri::command]
pub async fn cancel_sql(task_id: String) -> Result<(), String> {
    super::task::cancel_query(&task_id).await
}

#[tauri::command]
pub async fn rebuild_sqlite_table(
    cfg: DatabaseConfig,
    table: String,
    path: String,
) -> Result<(), String> {
    if !super::connection::is_sqlite(&cfg) {
        return Err("仅支持 SQLite".into());
    }
    tauri::async_runtime::spawn_blocking(move || drivers::sqlite::rebuild(&cfg, &table, &path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_table_ddl(cfg: DatabaseConfig, table: String) -> Result<String, String> {
    run_db(move || drivers::object_ddl_sync(&cfg, None, &table)).await
}

#[tauri::command]
pub async fn execute_sql_script(cfg: DatabaseConfig, sql: String) -> Result<String, String> {
    run_db_with_timeout(EXECUTE_TASK_TIMEOUT, move || {
        drivers::execute_script_sync(&cfg, &sql)
    })
    .await
}

#[tauri::command]
pub fn cancel_sql_file(run_id: String) -> Result<(), String> {
    super::task::cancel_sql_file(run_id)
}

#[tauri::command]
pub async fn run_sql_file(
    app: tauri::AppHandle,
    req: RunSqlFileReq,
) -> Result<RunSqlFileSummary, String> {
    super::task::run_sql_file(app, req).await
}

#[tauri::command]
pub async fn save_table_edits(
    cfg: DatabaseConfig,
    table: String,
    edits: Vec<String>,
) -> Result<(), String> {
    super::transaction::save_table_edits(cfg, table, edits).await
}

#[tauri::command]
pub fn cancel_dump_database_sql(job_id: String) -> Result<(), String> {
    super::backup::cancel_dump_database_sql(job_id)
}

#[tauri::command]
pub async fn dump_database_sql_to_file(
    app: tauri::AppHandle,
    cfg: DatabaseConfig,
    mode: String,
    path: String,
    job_id: String,
    table: Option<String>,
) -> Result<DumpSqlFileResult, String> {
    super::backup::dump_database_sql_to_file(app, cfg, mode, path, job_id, table).await
}

#[tauri::command]
pub async fn dump_database_sql(cfg: DatabaseConfig, mode: String) -> Result<String, String> {
    super::backup::dump_database_sql(cfg, mode).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn sqlite_cancel_interrupts_only_selected_worker() {
        let path = std::env::temp_dir().join(format!("xboard-{}.sqlite", uuid::Uuid::new_v4()));
        let cfg: DatabaseConfig = serde_json::from_value(serde_json::json!({
            "host": path, "port":0, "username":"", "password":"", "engine":"sqlite"
        }))
        .unwrap();
        mysql_connect(cfg.clone()).await.unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let handle = tokio::spawn(execute_sql(cfg.clone(),
            "WITH RECURSIVE x(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM x WHERE n<100000000) SELECT sum(n) FROM x".into(),Some(id.clone())));
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        assert!(
            execute_sql(cfg.clone(), "SELECT 2".into(), Some(id.clone()))
                .await
                .is_err()
        );
        assert!(execute_sql(cfg, "SELECT 3".into(), None).await.is_ok());
        cancel_sql(id).await.unwrap();
        let result = tokio::time::timeout(std::time::Duration::from_secs(3), handle)
            .await
            .unwrap()
            .unwrap();
        assert!(result.is_err());
        std::fs::remove_file(path).unwrap();
    }

    #[tokio::test]
    async fn sqlite_commands_share_the_same_database() {
        let path = std::env::temp_dir().join(format!("xboard-{}.sqlite", uuid::Uuid::new_v4()));
        let cfg: DatabaseConfig = serde_json::from_value(serde_json::json!({
            "host": path, "port":0, "username":"", "password":"", "engine":"sqlite"
        }))
        .unwrap();
        mysql_connect(cfg.clone()).await.unwrap();
        execute_sql_script(
            cfg.clone(),
            "CREATE TABLE demo(id INTEGER PRIMARY KEY, n TEXT);".into(),
        )
        .await
        .unwrap();
        assert_eq!(list_tables(cfg.clone()).await.unwrap(), ["demo"]);
        let cols = list_columns(cfg.clone(), "demo".into()).await.unwrap();
        assert_eq!(cols[0].key, "PRI");
        save_table_edits(
            cfg.clone(),
            "demo".into(),
            vec!["INSERT INTO demo VALUES(1,'ok')".into()],
        )
        .await
        .unwrap();
        let result = execute_sql(cfg.clone(), "SELECT n FROM demo".into(), None)
            .await
            .unwrap();
        assert_eq!(result.rows[0][0].as_deref(), Some("ok"));
        let values = execute_sql(cfg.clone(), "SELECT NULL, 'NULL', ''".into(), None)
            .await
            .unwrap();
        assert_eq!(
            values.rows[0],
            vec![None, Some("NULL".into()), Some("".into())]
        );
        let dump = dump_database_sql(cfg, "full".into()).await.unwrap();
        assert!(dump.contains("INSERT INTO"));
        std::fs::remove_file(path).unwrap();
    }
}
