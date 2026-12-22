export interface CommandSuggestion {
  command: string
  description: string
  source: 'history' | 'builtin'
}

const GLOBAL_HISTORY_KEY = 'sterm:cmd-history:global'
const MAX_HISTORY_ITEMS = 300
const SENSITIVE_CMD_REGEX = /(password\s*=|passwd\b|mysql\s+.*-p\S+|export\s+\w*(KEY|TOKEN|SECRET|PASS)\w*=)/i

export function isSafeHistoryCommand(cmd: string): boolean {
  const c = cmd.trim()
  if (c.length < 2 || c.length > 240) return false
  if (SENSITIVE_CMD_REGEX.test(c)) return false
  return true
}

export function loadPersistedHistory(hostId: string): string[] {
  try {
    const globalRaw = localStorage.getItem(GLOBAL_HISTORY_KEY)
    const hostRaw = localStorage.getItem(`sterm:cmd-history:${hostId}`)
    const globalList = globalRaw ? (JSON.parse(globalRaw) as string[]) : []
    const hostList = hostRaw ? (JSON.parse(hostRaw) as string[]) : []
    // hostList 放后面（权重更高，getCommandSuggestions 从尾部往前优先匹配）
    return mergeCommandHistories(globalList, hostList)
  } catch {
    return []
  }
}

export function appendPersistedHistory(hostId: string, command: string): void {
  if (!isSafeHistoryCommand(command)) return
  const cleaned = command.trim()
  const writeList = (key: string) => {
    try {
      const raw = localStorage.getItem(key)
      const prev = raw ? (JSON.parse(raw) as string[]) : []
      const next = [...prev.filter((c) => c !== cleaned), cleaned].slice(-MAX_HISTORY_ITEMS)
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // ignore storage quota errors
    }
  }
  writeList(GLOBAL_HISTORY_KEY)
  writeList(`sterm:cmd-history:${hostId}`)
}

/**
 * 合并多来源历史（越靠后优先级越高），自动去重并保留最近顺序
 */
export function mergeCommandHistories(...lists: string[][]): string[] {
  const combined: string[] = []
  for (const list of lists) {
    for (const item of list) {
      if (isSafeHistoryCommand(item)) {
        combined.push(item.trim())
      }
    }
  }
  const seen = new Set<string>()
  const deduped: string[] = []
  for (let i = combined.length - 1; i >= 0; i--) {
    const c = combined[i]
    if (!seen.has(c)) {
      seen.add(c)
      deduped.push(c)
      if (deduped.length >= MAX_HISTORY_ITEMS) break
    }
  }
  return deduped.reverse()
}

const BUILTIN_COMMANDS: Array<{ command: string; description: string }> = [
  // 系统与进程
  { command: 'ls -lah', description: '详细列出目录内容（含隐藏文件与大小）' },
  { command: 'ps aux | grep ', description: '按关键字查找运行中的进程' },
  { command: 'top -o %CPU', description: '按 CPU 占用实时监控进程' },
  { command: 'htop', description: '交互式系统资源监控' },
  { command: 'df -h', description: '查看各磁盘分区使用率' },
  { command: 'du -sh * | sort -hr | head -n 20', description: '查看当前目录占用最大的前 20 项' },
  { command: 'free -h', description: '查看内存与 Swap 使用情况' },
  { command: 'uptime', description: '查看系统运行时间与负载' },
  { command: 'uname -a', description: '查看内核与系统架构信息' },
  { command: 'whoami && id', description: '查看当前用户与所属组' },

  // 日志与文件查找
  { command: 'tail -f -n 100 ', description: '实时滚动查看日志最后 100 行' },
  { command: 'grep -rn "" .', description: '递归搜索文件内容' },
  { command: 'find . -name "" -type f', description: '按文件名查找文件' },
  { command: 'tar -czvf archive.tar.gz ', description: '打包并 gzip 压缩目录' },
  { command: 'tar -xzvf ', description: '解压 .tar.gz 压缩包' },
  { command: 'chmod +x ', description: '赋予脚本可执行权限' },

  // 网络与端口排障
  { command: 'ss -tulpn', description: '查看所有监听中的 TCP/UDP 端口与进程' },
  { command: 'netstat -tulpn', description: '查看监听端口与进程（传统）' },
  { command: 'lsof -i :', description: '查看指定端口被哪个进程占用' },
  { command: 'curl -I ', description: '仅请求 HTTP 响应头测试接口连通性' },
  { command: 'curl -sS -w "\\nHTTP:%{http_code} Time:%{time_total}s\\n" ', description: '测试接口状态码与响应耗时' },
  { command: 'ip addr show', description: '查看网卡与 IP 地址信息' },
  { command: 'ping -c 4 ', description: '测试网络连通性（发送 4 个包）' },

  // Systemd 服务与日志
  { command: 'systemctl status ', description: '查看服务运行状态' },
  { command: 'systemctl restart ', description: '重启系统服务' },
  { command: 'systemctl list-units --type=service --state=running', description: '列出所有运行中的服务' },
  { command: 'journalctl -u  -n 100 -f', description: '实时查看指定服务的 systemd 日志' },

  // Docker & 容器
  { command: 'docker ps -a', description: '查看所有容器（含已停止）' },
  { command: 'docker logs -f --tail 100 ', description: '实时查看容器日志最后 100 行' },
  { command: 'docker exec -it  /bin/bash', description: '进入容器交互终端' },
  { command: 'docker stats --no-stream', description: '查看各容器 CPU/内存占用快照' },
  { command: 'docker images', description: '列出本地镜像' },
  { command: 'docker compose ps', description: '查看 Compose 服务状态' },
  { command: 'docker compose logs -f --tail 100', description: '实时查看 Compose 日志' },
  { command: 'docker compose up -d', description: '后台启动 Compose 服务' },

  // Kubernetes
  { command: 'kubectl get pods -A', description: '查看所有命名空间的 Pod 状态' },
  { command: 'kubectl logs -f --tail=100 ', description: '实时查看 Pod 日志' },
  { command: 'kubectl describe pod ', description: '查看 Pod 详细事件与排障信息' },
  { command: 'kubectl exec -it  -- /bin/sh', description: '进入 Pod 容器终端' },
  { command: 'kubectl get svc,ing -A', description: '查看 Service 与 Ingress' },

  // Java / Spring Boot / Nginx / DB
  { command: 'jps -lv', description: '查看本机所有 Java 进程及启动参数' },
  { command: 'jstat -gcutil  1000 10', description: '每秒采样一次 JVM GC 情况' },
  { command: 'nginx -t && nginx -s reload', description: '校验 Nginx 配置并平滑重载' },
  { command: 'mysql -h 127.0.0.1 -u root -p', description: '登录 MySQL 客户端' },
  { command: 'redis-cli -h 127.0.0.1 -p 6379', description: '连接 Redis 命令行客户端' },
  { command: 'git status && git log -n 5 --oneline', description: '查看 Git 状态与最近 5 条提交' }
]

export function getCommandSuggestions(
  input: string,
  history: string[],
  limit = 6
): CommandSuggestion[] {
  const q = input.trim().toLowerCase()
  if (!q) return []

  const results: CommandSuggestion[] = []
  const seen = new Set<string>()

  // 1. 优先：历史命令前缀匹配（最近优先）
  for (let i = history.length - 1; i >= 0; i--) {
    const cmd = history[i]
    const low = cmd.toLowerCase()
    if (low === q) continue
    if (low.startsWith(q) && !seen.has(cmd)) {
      seen.add(cmd)
      results.push({ command: cmd, description: '历史命令', source: 'history' })
      if (results.length >= limit) return results
    }
  }

  // 2. 其次：内置运维词库前缀匹配
  for (const item of BUILTIN_COMMANDS) {
    if (item.command.toLowerCase().startsWith(q) && !seen.has(item.command)) {
      seen.add(item.command)
      results.push({ ...item, source: 'builtin' })
      if (results.length >= limit) return results
    }
  }

  // 3. 再次：历史命令模糊包含匹配
  for (let i = history.length - 1; i >= 0; i--) {
    const cmd = history[i]
    const low = cmd.toLowerCase()
    if (low === q) continue
    if (low.includes(q) && !seen.has(cmd)) {
      seen.add(cmd)
      results.push({ command: cmd, description: '历史命令', source: 'history' })
      if (results.length >= limit) return results
    }
  }

  // 4. 最后：内置运维词库模糊包含匹配（命令或中文说明）
  for (const item of BUILTIN_COMMANDS) {
    if (
      (item.command.toLowerCase().includes(q) || item.description.toLowerCase().includes(q)) &&
      !seen.has(item.command)
    ) {
      seen.add(item.command)
      results.push({ ...item, source: 'builtin' })
      if (results.length >= limit) return results
    }
  }

  return results
}
