//! 本机 GitHub / Gitee Push Webhook。只监听 127.0.0.1，密钥不对就拒绝。

use parking_lot::Mutex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::watch;

struct HookJob {
    id: String,
    git_url: String,
    branch: String,
}

struct Runtime {
    secret: String,
    jobs: Vec<HookJob>,
    stop: Option<watch::Sender<bool>>,
    task: Option<tauri::async_runtime::JoinHandle<()>>,
    port: u16,
    feishu_url: String,
    last_message: String,
    last_at: i64,
}

static RUNTIME: Mutex<Runtime> = Mutex::new(Runtime {
    secret: String::new(),
    jobs: Vec::new(),
    stop: None,
    task: None,
    port: 0,
    feishu_url: String::new(),
    last_message: String::new(),
    last_at: 0,
});

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookApply {
    pub enabled: bool,
    pub port: u16,
    pub secret: String,
    #[serde(default)]
    pub feishu_url: String,
    pub jobs: Vec<WebhookJobIn>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeishuNotice {
    pub url: String,
    pub title: String,
    pub template: String,
    pub text: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookJobIn {
    pub id: String,
    pub git_url: String,
    pub branch: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookStatus {
    pub running: bool,
    pub port: u16,
    pub url: String,
    pub last_message: String,
    pub last_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HookHit {
    job_id: String,
    repo: String,
    branch: String,
    pusher: String,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn note(message: impl Into<String>) {
    let mut rt = RUNTIME.lock();
    rt.last_message = message.into();
    rt.last_at = now_ms();
}

pub async fn shutdown() {
    let task = {
        let mut rt = RUNTIME.lock();
        if let Some(stop) = rt.stop.take() {
            let _ = stop.send(true);
        }
        rt.port = 0;
        rt.task.take()
    };
    if let Some(task) = task {
        task.abort();
        let _ = task.await;
    }
}

pub fn shutdown_on_exit() {
    let (stop, task) = {
        let mut rt = RUNTIME.lock();
        rt.port = 0;
        (rt.stop.take(), rt.task.take())
    };
    if let Some(tx) = stop {
        let _ = tx.send(true);
    }
    if let Some(task) = task {
        task.abort();
    }
}

#[tauri::command]
pub async fn ci_webhook_apply(app: AppHandle, input: WebhookApply) -> Result<WebhookStatus, String> {
    shutdown().await;
    store_feishu(&input.feishu_url);
    if !input.enabled {
        {
            let mut rt = RUNTIME.lock();
            rt.secret.clear();
            rt.jobs.clear();
            rt.last_message = "Webhook 已关闭".into();
            rt.last_at = now_ms();
        }
        return Ok(status());
    }
    let secret = input.secret.trim().to_string();
    if secret.len() < 6 {
        return Err("Webhook 密钥至少 6 位".into());
    }
    let port = input.port;
    if !(1024..=65535).contains(&port) {
        return Err("端口需要在 1024 到 65535 之间".into());
    }
    let jobs = input
        .jobs
        .into_iter()
        .filter(|job| !job.id.trim().is_empty() && !job.git_url.trim().is_empty())
        .map(|job| HookJob {
            id: job.id.trim().to_string(),
            git_url: job.git_url.trim().to_string(),
            branch: {
                let branch = job.branch.trim();
                if branch.is_empty() { "main".into() } else { branch.to_string() }
            },
        })
        .collect::<Vec<_>>();
    let listener = TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|e| format!("端口 {port} 无法监听: {e}"))?;
    let (stop_tx, stop_rx) = watch::channel(false);
    {
        let mut rt = RUNTIME.lock();
        rt.secret = secret;
        rt.jobs = jobs;
        rt.stop = Some(stop_tx);
        rt.port = port;
        rt.last_message = "正在等待 GitHub 或 Gitee 推送".into();
        rt.last_at = now_ms();
    }
    let task = tauri::async_runtime::spawn(async move {
        serve(app, listener, stop_rx).await;
    });
    RUNTIME.lock().task = Some(task);
    Ok(status())
}

#[tauri::command]
pub fn ci_webhook_status() -> WebhookStatus {
    status()
}

#[tauri::command]
pub async fn ci_feishu_notify(input: FeishuNotice) -> Result<(), String> {
    let template = match input.template.as_str() {
        "red" | "green" | "orange" | "blue" | "wathet" | "yellow" | "grey" => input.template.as_str(),
        _ => "blue",
    };
    post_feishu(input.url.trim(), input.title.trim(), template, input.text.trim()).await
}

fn store_feishu(url: &str) {
    let url = url.trim();
    RUNTIME.lock().feishu_url = if url.starts_with("https://") {
        url.to_string()
    } else {
        String::new()
    };
}

fn alert(title: &str, template: &str, text: &str) {
    let url = RUNTIME.lock().feishu_url.clone();
    if url.is_empty() {
        return;
    }
    let title = clip_text(title, 80);
    let text = clip_text(text, 800);
    let template = template.to_string();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = post_feishu(&url, &title, &template, &text).await {
            note(format!("飞书通知失败: {e}"));
        }
    });
}

fn clip_text(raw: &str, max: usize) -> String {
    let mut out = raw.trim().to_string();
    if out.chars().count() > max {
        out = out.chars().take(max).collect();
        out.push('…');
    }
    out
}

async fn post_feishu(url: &str, title: &str, template: &str, text: &str) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("飞书地址需要以 https:// 开头".into());
    }
    let body = json!({
        "msg_type": "interactive",
        "card": {
            "header": {
                "title": { "tag": "plain_text", "content": clip_text(title, 80) },
                "template": template
            },
            "elements": [
                { "tag": "div", "text": { "tag": "lark_md", "content": clip_text(text, 800) } }
            ]
        }
    });
    let client = Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .post(url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("飞书请求失败: {e}"))?;
    let status = resp.status();
    let raw = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("飞书返回 HTTP {status}"));
    }
    if let Ok(v) = serde_json::from_str::<Value>(&raw) {
        let code = v
            .get("code")
            .and_then(|c| c.as_i64())
            .or_else(|| v.get("StatusCode").and_then(|c| c.as_i64()));
        if let Some(code) = code {
            if code != 0 {
                let msg = v
                    .get("msg")
                    .or_else(|| v.get("StatusMessage"))
                    .and_then(|m| m.as_str())
                    .unwrap_or("飞书拒绝了这条通知");
                return Err(msg.to_string());
            }
        }
    }
    Ok(())
}

fn status() -> WebhookStatus {
    let rt = RUNTIME.lock();
    let running = rt.stop.is_some() && rt.port > 0;
    WebhookStatus {
        running,
        port: rt.port,
        url: if running {
            format!("http://127.0.0.1:{}/hooks/git", rt.port)
        } else {
            String::new()
        },
        last_message: rt.last_message.clone(),
        last_at: rt.last_at,
    }
}

async fn serve(app: AppHandle, listener: TcpListener, mut stop: watch::Receiver<bool>) {
    loop {
        tokio::select! {
            changed = stop.changed() => {
                if changed.is_err() || *stop.borrow() {
                    break;
                }
            }
            accepted = listener.accept() => {
                let Ok((stream, _)) = accepted else { continue };
                let app = app.clone();
                tokio::spawn(async move {
                    let _ = handle(app, stream).await;
                });
            }
        }
    }
}

async fn handle(app: AppHandle, mut stream: tokio::net::TcpStream) -> Result<(), String> {
    let _ = stream.set_nodelay(true);
    let (request, headers, body) = read_request(&mut stream).await?;
    let mut parts = request.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("/").split('?').next().unwrap_or("/");
    if method == "GET" && (path == "/" || path == "/hooks/git") {
        return write_json(&mut stream, 200, json!({"ok": true, "service": "xboard-git-webhook"})).await;
    }
    if method != "POST" || !(path == "/" || path == "/hooks/git") {
        return write_json(&mut stream, 404, json!({"ok": false, "message": "not found"})).await;
    }
    let secret = RUNTIME.lock().secret.clone();
    if !authorized(&headers, &body, &secret) {
        note("Webhook 密钥不正确，已拒绝");
        alert("触发钩子失败", "red", "**环节**\n触发钩子\n**说明**\n密钥不正确，请求已拒绝");
        return write_json(&mut stream, 401, json!({"ok": false, "message": "unauthorized"})).await;
    }
    let event = header(&headers, "x-github-event")
        .or_else(|| header(&headers, "x-gitee-event"))
        .or_else(|| header(&headers, "x-gitlab-event"))
        .unwrap_or_default();
    if event.eq_ignore_ascii_case("ping") {
        note("Webhook 连通测试成功");
        alert("触发钩子", "green", "**环节**\n触发钩子\n**说明**\nGitHub 或 Gitee 连通测试成功");
        return write_json(&mut stream, 200, json!({"ok": true, "message": "pong"})).await;
    }
    let payload: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    if payload.get("deleted").and_then(|v| v.as_bool()) == Some(true) {
        note("收到删除分支的推送，已忽略");
        alert("触发钩子", "orange", "**环节**\n触发钩子\n**说明**\n这是删除分支的推送，没有构建");
        return write_json(&mut stream, 200, json!({"ok": true, "ignored": "deleted"})).await;
    }
    let reference = text(&payload, "ref");
    if !reference.is_empty() && !reference.starts_with("refs/heads/") {
        note("收到的不是分支推送，已忽略");
        alert("触发钩子", "orange", "**环节**\n触发钩子\n**说明**\n收到的不是分支推送，没有构建");
        return write_json(&mut stream, 200, json!({"ok": true, "ignored": "not-branch"})).await;
    }
    let branch = reference.trim_start_matches("refs/heads/").to_string();
    let repo = repo_urls(&payload);
    if repo.is_empty() || branch.is_empty() {
        note("已收到请求，但没有仓库或分支");
        alert("触发钩子失败", "red", "**环节**\n触发钩子\n**说明**\n请求里没有仓库或分支");
        return write_json(&mut stream, 200, json!({"ok": true, "ignored": "empty"})).await;
    }
    let keys: Vec<String> = repo.iter().map(|url| repo_key(url)).filter(|k| !k.is_empty()).collect();
    let pusher = pusher_name(&payload);
    let matched: Vec<HookJob> = {
        let rt = RUNTIME.lock();
        rt.jobs
            .iter()
            .filter(|job| job.branch == branch && keys.iter().any(|key| key == &repo_key(&job.git_url)))
            .map(|job| HookJob {
                id: job.id.clone(),
                git_url: job.git_url.clone(),
                branch: job.branch.clone(),
            })
            .collect()
    };
    if matched.is_empty() {
        let repo_name = repo.first().cloned().unwrap_or_default();
        note(format!("收到 {branch} 推送，没有勾选自动部署的对应任务"));
        alert(
            "触发钩子",
            "orange",
            &format!("**环节**\n触发钩子\n**仓库**\n{repo_name}\n**分支**\n{branch}\n**说明**\n没有勾选自动构建的对应任务"),
        );
        return write_json(&mut stream, 200, json!({"ok": true, "matched": 0})).await;
    }
    for job in &matched {
        let _ = app.emit(
            "ci-webhook",
            HookHit {
                job_id: job.id.clone(),
                repo: repo.first().cloned().unwrap_or_default(),
                branch: branch.clone(),
                pusher: pusher.clone(),
            },
        );
    }
    note(format!("已触发 {} 个任务（{}）", matched.len(), branch));
    write_json(&mut stream, 200, json!({"ok": true, "matched": matched.len()})).await
}

fn authorized(headers: &[(String, String)], body: &[u8], secret: &str) -> bool {
    if secret.is_empty() {
        return false;
    }
    if let Some(sig) = header(headers, "x-hub-signature-256") {
        return github_signature_ok(secret, body, &sig);
    }
    if let Some(token) = header(headers, "x-gitee-token") {
        return same(secret, token.trim());
    }
    if let Some(token) = header(headers, "x-gitlab-token") {
        return same(secret, token.trim());
    }
    false
}

fn github_signature_ok(secret: &str, body: &[u8], header: &str) -> bool {
    let Some(hexsig) = header.trim().strip_prefix("sha256=") else {
        return false;
    };
    let Some(sig) = decode_hex(hexsig) else {
        return false;
    };
    let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, secret.as_bytes());
    ring::hmac::verify(&key, body, &sig).is_ok()
}

fn same(left: &str, right: &str) -> bool {
    let a = left.as_bytes();
    let b = right.as_bytes();
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b) {
        diff |= x ^ y;
    }
    diff == 0
}

fn decode_hex(input: &str) -> Option<Vec<u8>> {
    let bytes = input.as_bytes();
    if bytes.len() % 2 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len() / 2);
    let mut i = 0;
    while i < bytes.len() {
        let hi = hex_val(bytes[i])?;
        let lo = hex_val(bytes[i + 1])?;
        out.push((hi << 4) | lo);
        i += 2;
    }
    Some(out)
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn header<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str())
}

fn text(value: &Value, key: &str) -> String {
    value.get(key).and_then(|v| v.as_str()).unwrap_or("").trim().to_string()
}

fn repo_urls(payload: &Value) -> Vec<String> {
    let mut urls = Vec::new();
    for container in [payload.get("repository"), payload.get("project")] {
        for key in ["clone_url", "git_http_url", "http_url", "html_url", "web_url", "ssh_url", "git_ssh_url", "url"] {
            if let Some(url) = container.and_then(|r| r.get(key)).and_then(|v| v.as_str()) {
                let trimmed = url.trim();
                if !trimmed.is_empty() && !urls.iter().any(|u| u == trimmed) {
                    urls.push(trimmed.to_string());
                }
            }
        }
    }
    urls
}

fn pusher_name(payload: &Value) -> String {
    text(payload.get("pusher").unwrap_or(&Value::Null), "name")
        .if_empty(|| text(payload, "user_name"))
        .if_empty(|| text(payload.get("sender").unwrap_or(&Value::Null), "login"))
}

trait IfEmpty {
    fn if_empty(self, fallback: impl FnOnce() -> String) -> String;
}

impl IfEmpty for String {
    fn if_empty(self, fallback: impl FnOnce() -> String) -> String {
        if self.is_empty() { fallback() } else { self }
    }
}

fn repo_key(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/').trim_end_matches(".git");
    let no_scheme = trimmed.split("://").nth(1).unwrap_or(trimmed);
    let no_user = no_scheme.strip_prefix("git@").unwrap_or(no_scheme);
    let no_user = no_user.split('@').next_back().unwrap_or(no_user);
    let normalized = if let Some((host, path)) = no_user.split_once(':') {
        if host.contains('/') {
            no_user.to_string()
        } else {
            format!("{host}/{path}")
        }
    } else {
        no_user.to_string()
    };
    let mut parts = normalized.split('/').filter(|part| !part.is_empty());
    let host = parts.next().unwrap_or("").split(':').next().unwrap_or("").to_ascii_lowercase();
    let owner = parts.next().unwrap_or("").to_ascii_lowercase();
    let repo = parts.next().unwrap_or("").to_ascii_lowercase();
    if host.is_empty() || owner.is_empty() || repo.is_empty() {
        String::new()
    } else {
        format!("{host}/{owner}/{repo}")
    }
}

async fn read_request(stream: &mut tokio::net::TcpStream) -> Result<(String, Vec<(String, String)>, Vec<u8>), String> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 4096];
    let header_end = loop {
        if buf.len() > 64 * 1024 {
            return Err("请求头过大".into());
        }
        let n = tokio::time::timeout(Duration::from_secs(8), stream.read(&mut tmp))
            .await
            .map_err(|_| "读取超时".to_string())?
            .map_err(|e| format!("读取失败: {e}"))?;
        if n == 0 {
            return Err("连接已关闭".into());
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos + 4;
        }
    };
    let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head.split("\r\n");
    let request = lines.next().unwrap_or("").to_string();
    let mut headers = Vec::new();
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((key, value)) = line.split_once(':') {
            headers.push((key.trim().to_ascii_lowercase(), value.trim().to_string()));
        }
    }
    let len = header(&headers, "content-length")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(0);
    if len > 2 * 1024 * 1024 {
        return Err("请求体过大".into());
    }
    let mut body = buf[header_end..].to_vec();
    while body.len() < len {
        let n = tokio::time::timeout(Duration::from_secs(8), stream.read(&mut tmp))
            .await
            .map_err(|_| "读取超时".to_string())?
            .map_err(|e| format!("读取失败: {e}"))?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(len);
    Ok((request, headers, body))
}

async fn write_json(stream: &mut tokio::net::TcpStream, code: u16, body: Value) -> Result<(), String> {
    let payload = body.to_string();
    let reason = match code {
        200 => "OK",
        401 => "Unauthorized",
        404 => "Not Found",
        _ => "OK",
    };
    let raw = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
        payload.len()
    );
    stream
        .write_all(raw.as_bytes())
        .await
        .map_err(|e| format!("响应失败: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::repo_key;

    #[test]
    fn github_and_gitee_urls_match() {
        assert_eq!(
            repo_key("https://github.com/example/demo.git"),
            "github.com/example/demo"
        );
        assert_eq!(
            repo_key("git@gitee.com:example/demo-deploy.git"),
            "gitee.com/example/demo-deploy"
        );
        assert_eq!(
            repo_key("https://gitee.com/example/demo-deploy"),
            repo_key("https://gitee.com/example/demo-deploy.git")
        );
    }
}
