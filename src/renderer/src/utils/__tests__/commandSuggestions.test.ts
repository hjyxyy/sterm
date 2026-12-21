import { describe, expect, it } from 'vitest'
import { getCommandSuggestions } from '../commandSuggestions'

describe('Terminal Command Suggestions', () => {
  it('matches built-in ops commands by prefix and Chinese description', () => {
    const dockerRes = getCommandSuggestions('docker ', [])
    expect(dockerRes.length).toBeGreaterThan(0)
    expect(dockerRes[0].command.startsWith('docker ')).toBe(true)

    const zhRes = getCommandSuggestions('端口', [])
    expect(zhRes.some((s) => s.command.includes('ss -tulpn'))).toBe(true)
  })

  it('prioritizes recent session history commands over built-ins', () => {
    const res = getCommandSuggestions('tail', ['tail -f /var/log/app.log'])
    expect(res[0].command).toBe('tail -f /var/log/app.log')
    expect(res[0].source).toBe('history')
  })
})
