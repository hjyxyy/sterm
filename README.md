# sterm

跨平台（macOS & Windows）终端、数据库与大模型一体化运维工作台，参考 Termius 与 Navop 设计，以 **组级 SSH 配置继承** 为核心亮点。

## 核心特性

1. **无限层级分组 + SSH 配置继承引擎**
   - 在任意 Group 上配置公共 SSH 模板（端口、用户名、认证方式、凭据引用、跳板机 ProxyJump、保活参数、启动命令）。
   - 子组和组内主机自动自顶向下继承配置，UI 逐字段标注「继承自 `<组名>`」/「凭据」/「当前覆盖」，支持一键恢复继承。
   - **统一凭据库**：密码、私钥、大模型 API Key 全部通过操作系统安全存储（macOS Keychain / Windows DPAPI）加密保存。

2. **多标签 SSH 终端**
   - 基于 `xterm.js` + `ssh2`，支持多标签并发、窗口自适应缩放、多跳跳板机穿透与一键连通性测试。

3. **多引擎数据库管理 + 组 SSH 隧道复用**
   - 支持 **MySQL / MariaDB、PostgreSQL、Redis、SQLite、Oracle (Thin)、SQL Server、达梦 (DM8)**。
   - 勾选「复用所属组 SSH 隧道」后，自动利用所属组的跳板机或同组主机建立本地端口转发，直连内网库。
   - 内置 Schema / 表结构浏览、SQL / Redis 命令编辑器、结果集表格与 CSV/JSON 导出。
   - *达梦 (DM8) 说明*：默认通过动态加载外挂官方 `dmdb` 驱动，按需执行 `pnpm add dmdb` 即可启用。

4. **OpenAI 兼容大模型助手**
   - 支持配置多个 Provider（本地 Ollama、内网 vLLM、DeepSeek、Qwen、OpenAI 等）。
   - 自动感知当前终端输出片段或数据库表结构上下文，流式生成命令与 SQL，并支持一键填入终端/SQL 编辑器（高危命令二次确认拦截）。

## 快速启动

```bash
pnpm install
pnpm dev
```

## 测试与打包

```bash
# 类型检查与核心继承引擎单元测试
pnpm typecheck
pnpm test

# 构建生产包
pnpm build

# 打包 macOS (.dmg/.zip) 或 Windows (.exe/.zip)
pnpm pack:mac
pnpm pack:win
```
