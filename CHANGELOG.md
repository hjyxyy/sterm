# Changelog

## v0.3.0 (2026-12-22)

### 新特性 (Features)

- **专业 SQL 查询工作区（CodeMirror 6）**
  - 顶栏新增显眼的「SQL 查询」视图与「新建查询」按钮，支持同时开启多个独立查询页签。
  - 支持按数据库方言（MySQL / PostgreSQL / SQLite / Oracle / SQL Server / DM）进行 **SQL 关键字语法高亮**。
  - 内置 **SQL 关键字 + 当前库全部表名 + 字段名** 实时自动补全提示，支持 **选中部分 SQL 执行**（`⌘/Ctrl + Enter`）。
- **Navicat 风格平铺折叠式数据库树 & 一键重连**
  - 去掉下拉选择框，左侧直接平铺展示所有数据库（默认折叠），点击任意库后展开只显示该库下的表并自动切换默认库上下文。
  - 数据库节点悬停可直接点击「新建表」「新建 SQL 查询」；顶栏新增连接状态灯与一键 **「重连」** 按钮（自动断开重建连接及组 SSH 隧道）。
- **Redis 全类型智能查看与可视化写入/删除**
  - 双击任意 Redis Key 自动识别 `TYPE` 与 `TTL`，支持 **`string` / `hash` / `list` / `set` / `zset` / `stream`** 全 6 种数据结构结构化表格展示（彻底解决复合类型报 `WRONGTYPE` 问题）。
  - 新增可视化 **「+ 新增 Key / 写入数据」** 弹窗（支持 6 种类型与可选 TTL）及 **「删除 Key」** 功能，全部 7 种数据库均已具备可视化写入能力。
- **SSH 终端行内幽灵文本补全（Inline Ghost Text）**
  - 输入命令前缀时，光标正后方紧跟淡灰色剩余补全提示（优先匹配历史命令与内置运维词库），按 **右方向键 `→`** 即可一键补全；按 `Esc` 可临时隐藏，原生 `Tab` 仍交给远端补全路径，底部多候选列表完整保留。

---

## v0.2.0 (2026-12-21)

### 新特性 (Features)

- **Navicat 风格数据库工作台全面升级**
  - **按库切换展示**：左侧新增数据库下拉选择器与表名搜索过滤，选中库后再展示对应数据表（同时展示空库，不再平铺全部库）。
  - **新建库 & 可视化新建表**：支持新建数据库（字符集/排序规则选择与 SQL 预览）及可视化字段设计器建表（主键、可空、自增、默认值、注释与 DDL 实时预览）。
  - **表右键菜单 & 设计表**：支持查看数据、预览表结构、设计表（可视化 `ALTER TABLE ADD/DROP COLUMN`）、查看建表 DDL、发送查询到 SQL 编辑器、清空表（TRUNCATE）与删除表（DROP）。
  - **数据浏览三视图 & 完整增删改（CRUD）**：双击表名直达「数据」视图（支持分页与 CSV/JSON 导出）；支持双击单元格行内编辑与批量保存、可视化「+ 新增行」、以及行首勾选框 + 顶部「批量删除」。
- **SSH 终端命令提示补全与端到端自测**
  - 内置 Linux / Docker / K8s / Systemd / Nginx / Java / 网络排障 / MySQL / Redis 常用运维命令词库，并优先联想当前会话历史命令；支持点击或 `Option/Alt + →` 快速补全（保留原生 `Tab` 给远端路径补全）。
  - 新增真实 `ssh2` 协议级端到端自动化测试（覆盖组继承凭据直连、子组 ProxyJump 两跳穿透 PTY 交互及组 SSH 隧道本地 TCP 端口转发）。
- **大模型助手体验升级**
  - 默认内置 **DeepSeek (V3 / R1)**、**Google Gemini (2.5 Flash)**、**通义千问 (Qwen Plus)**、**OpenAI (GPT-4o mini)**、**本地 Ollama**，老用户启动自动平滑补齐；AI 设置弹窗提供一键添加 **Gemini 2.5 Pro**、**智谱 GLM-4**、**内网 vLLM** 等预设。
  - 右侧 AI 对话框改为默认隐藏，点击顶栏「AI 助手」按需呼出，抽屉右上角支持一键收起。

### 问题修复 (Bug Fixes)

- 修复 MySQL 19 位雪花算法 `BIGINT` 主键在 JS `Number` 下末尾精度丢失导致 `DELETE` / `UPDATE` 无法命中的问题（开启 `supportBigNumbers: true, bigNumberStrings: true`）。
- 修复 MySQL 日期字段默认转换为 UTC `Date` 对象导致展示格式异常与 `WHERE` 时区偏移问题（开启 `dateStrings: true`）。
- 修复 MySQL 8 `information_schema.COLUMNS` 列名大小写差异导致主键识别失败的问题。
- 新增 `DELETE` / `UPDATE` 影响行数校验，若影响 `0` 行则明确提示并展示实际执行的 SQL。
- 修复 CI 打包阶段 `electron-builder` 默认自动发布导致报错的问题（显式传入 `--publish never`）。

---

## v0.1.0 (2026-12-21)

- 首个跨平台（macOS & Windows）MVP 发行版：组级 SSH 继承引擎、多标签 SSH 终端、多引擎数据库工作台（含组 SSH 隧道复用）与 OpenAI 兼容大模型助手。
