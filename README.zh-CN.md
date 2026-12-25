# Xboard

**面向 Windows 与 macOS 的桌面工作台，集数据库开发、服务器运维与 API 调试于一体。**

[![Version](https://img.shields.io/badge/version-2.3.2-informational.svg)](https://github.com/LeoTrump1024/Xborad) [![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey.svg)](https://github.com/LeoTrump1024/Xborad) [![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB.svg?logo=tauri&logoColor=white)](https://v2.tauri.app/) [![Vue](https://img.shields.io/badge/Vue-3-4FC08D.svg?logo=vue.js&logoColor=white)](https://vuejs.org/)

[English](./README.md) | **简体中文**

当前版本：`2.3.2`

[项目预览](#项目预览) · [从源码构建](#从源码构建) · [许可证](#许可证)

Xboard 将数据库连接、远程终端和 HTTP 请求集中在同一个窗口中。当接口返回过期数据时，你可以重放请求、在 Redis 中检查缓存值、与数据库记录比对，并通过 SSH 查看服务器日志。

连接配置默认保存在本机。无需运行 Web 服务即可在本地使用；账号同步与 AI 辅助均为可选功能。

## 项目预览

点击截图查看原图。

| 本地软件服务 | 数据库工作台 |
| :--- | :--- |
| [![软件服务列表，MySQL 正在 3306 端口运行](./docs/images/previews/service-catalog.png)](./xboard-web/src/assets/desktop/service-catalog.png) | [![MySQL 数据库树和 biz_order 订单表的字段与数据](./docs/images/previews/mysql-orders.png)](./xboard-web/src/assets/desktop/mysql-orders.png) |
| **搭建开发环境。** 按分类选择 Nginx、MySQL、Redis 等软件和版本。服务启动后，可以直接在卡片上查看端口、打开配置和日志。 | **查看订单数据。** 从左侧展开 MySQL 数据库，打开 `biz_order` 表。按订单状态筛选记录，再按金额排序或导出结果。 |

| API 请求调试 | 远程终端 |
| :--- | :--- |
| [![API 工作区左侧编辑请求参数，右侧查看响应](./docs/images/previews/http-client.png)](./xboard-web/src/assets/desktop/http-client.png) | [![SSH 终端中的 Ubuntu 系统负载、磁盘和内存用量](./docs/images/previews/ssh-session.png)](./xboard-web/src/assets/desktop/ssh-session.png) |
| **复现接口问题。** 粘贴 cURL 或输入请求地址，在左侧调整参数、请求头和请求体，发送后在右侧查看响应。 | **查看服务器状态。** 通过 SSH 登录 Ubuntu，查看系统负载、磁盘和内存用量。需要检查配置时，可以切换到同一台主机的文件视图。 |

| Xboard 智能助手 | 工具箱 |
| :--- | :--- |
| [![选中数据库连接后，智能助手提供编写 SQL、优化查询和排查报错的入口](./docs/images/previews/ai-workspace.png)](./xboard-web/src/assets/desktop/ai-workspace.png) | [![工具箱中的 AI 工具分类、搜索框和收藏入口](./docs/images/previews/tool-catalog.png)](./xboard-web/src/assets/desktop/tool-catalog.png) |
| **围绕当前数据库提问。** 选中连接后，输入 `@` 添加相关表，让助手编写 SQL、分析执行计划或排查报错。 | **找到常用工具。** 按写作、图像、编程等分类浏览 AI 工具，也可以按名称或用途搜索，把常用项加入收藏。 |

## 功能概览

| 工作区 | 常用任务 |
| --- | --- |
| 数据库 | 浏览 Schema、搜索表注释、使用自动补全编写 SQL、编辑行数据，并将结果导出为 CSV、Excel 或 JSON。 |
| Redis | 切换逻辑数据库、查看与编辑值、管理过期时间。 |
| 服务器 | 打开 SSH 终端、通过 SFTP 传输文件、转发端口并管理 Docker 工作负载。 |
| 部署 | 发布网站和 Java 应用、查看构建日志，并从 Gitee、GitHub 或 GitLab 触发发布。 |
| 监控 | 检查网站可用性、管理 TLS 证书，并通过飞书或 Webhook 发送告警。 |
| API 调试 | 导入 cURL 命令、编辑请求头和请求体、查看响应，并捕获 HTTP 流量进行调试。 |
| 本地服务 | 安装和管理 Nginx、MySQL、PostgreSQL、Redis、Node.js 等软件的受支持版本。可用软件包因平台而异。 |
| 工具箱 | 记事、绘图、格式化数据以及执行网络诊断。 |

数据库工作区支持 MySQL、MariaDB、SQLite、PostgreSQL、SQL Server、Oracle 和 MongoDB。编辑、取消查询和导出能力因数据库引擎而异。连接现有数据库与安装本地数据库服务是两个独立功能。

## 使用 SQLite 快速体验

无需配置数据库服务器或云端账号，即可体验查询编辑器。

1. 在首页创建 SQLite 连接，并选择一个本地 SQLite 数据库文件。
2. 打开连接，新建查询标签页，按 **F5** 执行以下语句。

```sql
SELECT sqlite_version() AS engine_version,
       NULL AS missing_value,
       '' AS empty_string,
       'NULL' AS literal_text;
```

结果展示了表格如何区分缺失值、空字符串和字面文本 `NULL`。该查询不会修改数据库。

| 快捷键 | 数据库操作 |
| --- | --- |
| `F5` | 执行当前查询 |
| `Ctrl+T` | 新建查询标签页 |
| `Ctrl+Shift+F` | 格式化 SQL |
| `Ctrl+S` | 保存行或结构修改 |
| `Ctrl+Alt+N` | 新建表 |
| `Shift+F4` | 新建数据库 |

## 从源码构建

### 桌面应用

安装 Node.js 18 或更高版本及 npm、[通过 rustup 安装的 Rust](https://rustup.rs/)，以及对应平台的 [Tauri 2 前置依赖](https://v2.tauri.app/start/prerequisites/)。Windows 构建需要 MSVC C++ 构建工具和 WebView2；macOS 需要安装 Xcode 命令行工具。

在仓库根目录执行以下命令。

```sh
npm ci
npm run tauri dev
```

Tauri 会在 `http://localhost:1420` 启动 Vite 并打开桌面窗口。请使用桌面窗口测试原生命令。仅运行 `npm run dev` 只会启动前端。

| 命令 | 用途 |
| --- | --- |
| `npm run tauri dev` | 连接本地 API（`http://localhost:5174`）运行桌面应用。 |
| `npm run tauri pro` | 连接线上 API（`https://xboard.com.cn`）运行开发构建。操作可能影响线上数据。 |
| `npm run typecheck` | 检查 Vue 组件和 TypeScript。 |
| `npm run build` | 将桌面前端构建到 `dist/`。 |
| `node build.mjs --dry-run` | 预览打包命令，不修改文件，也不执行编译。 |

设置 `XB_API_BASE` 可覆盖默认 API 端点。桌面端启动器在两种开发模式下均接受该变量。

### 官网与管理后台

[web 项目](xboard-web/) 拥有独立的依赖，提供官网、账号 API、版本下载和管理后台。如需在本地使用这些功能，请在另一个终端启动该项目。

```sh
cd xboard-web
npm ci
```

在 MySQL 8 中执行 [db/xboard.sql](db/xboard.sql)，创建默认的 `xboard` 数据库和数据表。将 [.env.example](xboard-web/.env.example) 复制为 `xboard-web/.env`，并配置 `XB_DB_HOST`、`XB_DB_PORT`、`XB_DB_NAME`、`XB_DB_USER` 和 `XB_DB_PASS`。首次请求 API 前请设置 `XB_ADMIN_INIT_PASS`。服务在初始化期间需要创建和修改数据表的权限。

```sh
npm run dev
```

打开[本地官网](http://localhost:5174)或[管理后台](http://localhost:5174/admin)。登录后请修改初始管理员密码。数据库凭据和 `XB_IMG_KEY` 只应保存在服务器端。生产环境配置参见 [Web 部署指南](xboard-web/README.md)。

### 仓库结构

| 路径 | 职责 |
| --- | --- |
| [src/views](src/views/) | 数据库、服务器、测试和本地服务等 Vue 3 工作区 |
| [src/components](src/components/) | Naive UI 组件、编辑器、终端和连接表单 |
| [src/stores](src/stores/) | 会话、账号和设置的 Pinia Store |
| [src/api](src/api/) | 原生命令的 TypeScript 绑定 |
| [src-tauri/src](src-tauri/src/) | 数据库驱动、远程会话和系统操作的 Rust 实现 |
| [src-tauri/permissions](src-tauri/permissions/) | 桌面窗口的 Tauri 命令权限 |
| [xboard-web](xboard-web/) | 官网、管理后台和 Node.js API |
| [scripts](scripts/) | 开发启动器、回归检查、版本管理和发布签名 |

新增桌面命令时，请在 [lib.rs](src-tauri/src/lib.rs) 中注册，并检查[命令白名单](src-tauri/permissions/allow-app-commands.toml)。仅 Rust 编译成功并不会授予窗口调用该命令的权限。

## 数据与隐私

### AI 辅助

在设置中配置模型提供商后，可以生成 SQL、解释 Redis 命令或分析终端输出。执行生成的命令前请先检查。查询结果可能会发送给所配置的提供商。

Xboard 默认要求确认。你可以分别允许自然语言查询、修正后的只读重试、助手主动发起的查询、SQL 卡片执行和常见 Redis 读取。这些设置对**设备上的所有连接**生效。请尽量使用只读数据库账号。写入、结构变更、批处理、SSH 命令、HTTP 请求和无法识别的语句仍需确认。

### 连接同步与迁移

**迁移前请备份服务器数据库和每台设备。** 请将每台设备的 `app.db` 与 `vault.key` 一起保存在受保护的存储位置。旧备份可能包含明文凭据。

1. 先升级 `xboard-web`，再升级所有桌面客户端。服务端会创建 `xb_sync_state`，并以 HTTP 426 拒绝旧版连接同步请求。不要将旧版服务端指向已迁移的数据库。
2. 在第一台设备上打开 **账号中心 → 数据模式 → 云端数据**，设置至少 12 个字符的独立同步口令，然后同步连接。在其他设备上输入相同的口令。
3. 请妥善保存同步口令。重置账号密码无法找回该口令。每台设备使用本地密钥保护派生密钥。未设置口令时，客户端不会上传本地连接。
4. 确认首次同步成功。此操作会将账号在 `xb_connections` 中的旧版明文凭据替换为客户端加密的连接配置。服务端仍会保存连接名称、类型、主机、端口和用户名作为元数据。云端笔记、旧备份和数据库日志不在此次迁移范围内。

同步会比较每条连接的本地、远端和上次同步版本。不同连接的修改会自动合并。删除操作使用加密标记。如果双方修改了同一条连接，整个同步过程会停止。请保留两份副本，协调冲突配置后重试。如果另一台设备先提交了修改，请重新同步。

## 数据库操作与恢复

| 操作 | 行为与限制 |
| --- | --- |
| 预览结果 | 表格只渲染可见行，并在内存中最多保留 10,000 行预览数据。如需完整表数据，请导出到文件。大多数非空单元格值以字符串形式传输。 |
| 保存修改 | 编辑行数据需要完整的主键。表格事务保存要求 MySQL 和 MariaDB 使用 InnoDB。多条 MongoDB 修改需要支持事务的部署。请在 SQL 脚本中显式管理事务。 |
| 停止查询 | SQLite、MySQL、MariaDB、PostgreSQL 和 Oracle 使用驱动中断或数据库取消机制。SQL Server 和 MongoDB 只能在本地停止等待，服务端查询仍会继续。重试写入前请检查服务端状态。 |
| 导出表 | SQLite 保留原始定义、索引和触发器。MySQL 使用 `SHOW CREATE TABLE`。PostgreSQL 和 SQL Server 使用系统目录。SQL Server 索引生成使用 `STRING_AGG`。Oracle 需要访问 `DBMS_METADATA`。MongoDB 导出使用 mongosh 和 EJSON。 |

**停止查询不会撤销已提交的写入。** 如果无法确认提交结果，请先刷新数据再重试。请使用数据库原生备份工具，并针对复杂类型、分区、跨表依赖、序列和授权演练恢复流程。

**备份并重建会清空表数据。** 对于普通 SQLite 表，Xboard 会锁定写入、检查外键、验证结构、写入新备份，并在事务内重建。MySQL 和 MariaDB 会在备份和结构验证后执行 `TRUNCATE`。请先暂停外部写入。其他数据库引擎不提供此操作。

## 运行检查

请先在两个项目中安装 npm 依赖。P1 检查还需要 Python 3（含 SQLite）、Bash 和临时 Ed25519 密钥。在 Windows 上，脚本会通过 Git for Windows 定位 Bash。

```sh
npm run typecheck
cargo test --locked --lib --manifest-path src-tauri/Cargo.toml
node scripts/p0-regression.mjs
node scripts/p1-regression.mjs
npm --prefix xboard-web run build
```

## 打包与发布

请在目标操作系统上运行 [build.mjs](build.mjs)。在版本号提示处按回车可沿用当前版本，也可以显式输入三段式版本号。

```sh
node build.mjs
node build.mjs 2.4.0 --dry-run
node build.mjs 2.4.0
```

示例中的 `2.4.0` 为计划发布的版本。正式构建会将版本同步到 npm 与 Cargo 清单、两个锁文件、Tauri 配置以及中英文 README。如果后续编译失败，已更新的版本号会保留，便于重试。

| 平台 | 产物目录 |
| --- | --- |
| Windows NSIS 安装包 | `src-tauri/target/release/bundle/nsis/` |
| macOS 应用与 DMG | `src-tauri/target/<target-triple>/release/bundle/` |
| 已签名的 macOS 发布包与 `SHA256SUMS.txt` | `src-tauri/target/mac-release/v<version>/` |

### macOS 签名与公证

使用 `--arch arm64` 或 `--arch x64` 构建单一架构。如需分别构建 Apple Silicon 和 Intel 安装包，请安装两个 Rust 目标。

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
node build.mjs 2.4.0 --arch all
```

对外分发前，请在钥匙串中安装 Developer ID Application 证书及其私钥。将 `APPLE_SIGNING_IDENTITY` 设置为完整身份名称，将 `APPLE_TEAM_ID` 设置为团队 ID。仅创建证书签名请求无法用于签署应用。

```sh
security find-identity -v -p codesigning
xcrun notarytool store-credentials "xboard-notary"
npm run release:mac -- --dry-run
node build.mjs 2.4.0 --arch all --notarize
```

如果使用其他钥匙串配置，请设置 `NOTARY_PROFILE`。发布脚本会完成签名、提交公证、装订票据，并检查 Gatekeeper 验证结果。

### 桌面端更新签名

1. 在离线签名环境中生成 Ed25519 PEM 密钥对。私钥不得存放在仓库、客户端或 Web 服务器中。
2. 运行 `node scripts/sign-update.mjs private.pem --public-key`，并在**编译前**将输出的 `XB_UPDATE_PUBLIC_KEY` 设置到桌面端构建环境。
3. 使用 `node scripts/sign-update.mjs private.pem 2.4.0 setup.exe` 为每个最终产物签名。请替换为准确的发布版本和文件名；如果发布后的文件名不同，请将其作为最后一个参数传入。
4. 将生成的 `XB_UPDATE_SIGNATURES` JSON 合并到 Web 服务器同名环境变量中。保留其他版本和平台的签名，然后重启服务。

服务端按平台和通道选择已签名的发布版本。客户端会验证 Ed25519 签名和 SHA-256 摘要。自动安装需要同时具备签名和内嵌公钥。

### 部署健康检查

每个部署任务可以配置 HTTP(S) 健康检查端点和回滚脚本。远端主机需要 Bash、curl 并能访问该端点。请保留可恢复的发布版本，并在修改配置后重新同步现有的 Webhook 任务。

部署脚本成功后，Xboard 最多执行五次健康检查。HTTP 2xx 响应表示成功。如果部署或验证失败，Xboard 会运行配置的回滚脚本并检查恢复情况，但发布仍会标记为失败。未配置回滚脚本时，需要手动恢复。在上传中断、连接丢失或进程终止后，请检查远端状态。

## 版本说明


<details>
<summary>2.0.0 版本 · 2026 年 11 月 30 日</summary>

- 将自动发布和部署日志移至项目设置。远程 Webhook 服务可以在桌面应用关闭时处理 Gitee、GitHub 和 GitLab 事件。
- 新增远程文件选择、上传进度、JDK 检测、OpenJDK 安装和可搜索的项目日志。
- 新增支持图表、表格和白板的云端笔记，以及 Cloudflare Tunnel 流量统计和定时网站检查。
- 管理后台新增设备与操作记录、会员配额和飞书通知。
- 修复退出登录后历史记录未刷新、表格编辑中的 SQL 标识符转义，以及 Tauri 内容安全策略下的生产环境样式问题。

</details>

## 许可证

© 2026 leoTrump。保留所有权利。本声明覆盖项目全部代码，各权利人保留各自权利，详见 [LICENSE](LICENSE)。原有代码适用[第三方许可声明](THIRD_PARTY_NOTICES.txt)中的条款。
