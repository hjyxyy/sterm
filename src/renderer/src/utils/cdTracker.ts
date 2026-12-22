function normalizePosix(p: string): string {
  const isAbs = p.startsWith('/')
  const parts = p.split('/')
  const stack: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (stack.length > 0) stack.pop()
    } else {
      stack.push(part)
    }
  }
  return (isAbs ? '/' : '') + stack.join('/') || (isAbs ? '/' : '.')
}

/**
 * 解析用户在终端提交的命令中的 cd 目标路径
 */
export function resolveCdTarget(
  commandLine: string,
  currentDir: string,
  homeDir: string,
  prevDir?: string
): string | null {
  const trimmed = commandLine.trim()
  if (!trimmed) return null

  // 取链式命令里最后一个 cd（例如 `cd /var && cd log`）或单个 `cd ...`
  const segments = trimmed.split(/&&|;/).map((s) => s.trim())
  let matchedDir: string | null = null
  let cur = currentDir || homeDir || '/'
  let prev = prevDir || cur

  for (const seg of segments) {
    const m = seg.match(/^cd(?:\s+(.*))?$/)
    if (!m) continue

    let rawArg = (m[1] || '').trim()
    // 去掉首尾引号
    if (
      (rawArg.startsWith('"') && rawArg.endsWith('"')) ||
      (rawArg.startsWith("'") && rawArg.endsWith("'"))
    ) {
      rawArg = rawArg.slice(1, -1)
    }

    let next: string
    if (!rawArg || rawArg === '~') {
      next = homeDir || '/'
    } else if (rawArg.startsWith('~/')) {
      const base = (homeDir || '/').replace(/\/+$/, '')
      next = normalizePosix(`${base}/${rawArg.slice(2)}`)
    } else if (rawArg === '-') {
      next = prev
    } else if (rawArg.startsWith('/')) {
      next = normalizePosix(rawArg)
    } else {
      const base = cur.replace(/\/+$/, '')
      next = normalizePosix(`${base}/${rawArg}`)
    }

    prev = cur
    cur = next
    matchedDir = next
  }

  return matchedDir
}

/**
 * 从远端终端输出中提取标准 OSC 7 工作目录通知：\x1b]7;file://host/path\x07
 */
export function extractOsc7Path(chunk: string): string | null {
  // eslint-disable-next-line no-control-regex
  const regex = /\x1b\]7;file:\/\/[^/\x07\x1b]*(\/[^\x07\x1b]*)(?:\x07|\x1b\\)/g
  let lastMatch: string | null = null
  let m: RegExpExecArray | null
  while ((m = regex.exec(chunk)) !== null) {
    try {
      lastMatch = decodeURIComponent(m[1])
    } catch {
      lastMatch = m[1]
    }
  }
  return lastMatch
}
