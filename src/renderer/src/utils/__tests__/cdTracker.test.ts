import { describe, expect, it } from 'vitest'
import { extractOsc7Path, resolveCdTarget } from '../cdTracker'

describe('Terminal cd Tracker', () => {
  it('resolves absolute, relative, parent, home, and chained cd commands', () => {
    expect(resolveCdTarget('cd /var/log', '/home/ops', '/home/ops')).toBe('/var/log')
    expect(resolveCdTarget('cd logs', '/var', '/home/ops')).toBe('/var/logs')
    expect(resolveCdTarget('cd ../etc', '/var/log', '/home/ops')).toBe('/var/etc')
    expect(resolveCdTarget('cd', '/var/log', '/home/ops')).toBe('/home/ops')
    expect(resolveCdTarget('cd ~/projects/sterm', '/var/log', '/home/ops')).toBe(
      '/home/ops/projects/sterm'
    )
    expect(resolveCdTarget('cd -', '/var/log', '/home/ops', '/opt/app')).toBe('/opt/app')
    expect(resolveCdTarget('cd /opt && cd app/bin', '/home/ops', '/home/ops')).toBe('/opt/app/bin')
    expect(resolveCdTarget('ls -la', '/home/ops', '/home/ops')).toBeNull()
  })

  it('extracts working directory from OSC 7 escape sequences', () => {
    const seq = '\x1b]7;file://myhost/var/log/nginx%20logs\x07$ '
    expect(extractOsc7Path(seq)).toBe('/var/log/nginx logs')
  })
})
