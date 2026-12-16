import { describe, expect, it, vi } from 'vitest'
import { resolveMcpIcon } from './mcpIcons'

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const png = `data:image/png;base64,${PNG.toString('base64')}`
const server = 'https://mcp.example.com/mcp'

describe('MCP icons', () => {
  it('accepts only checked images from data or the connector’s own HTTPS site, without credentials', async () => {
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => new Response(PNG))
    const resolve = (src: string, extra = {}) =>
      resolveMcpIcon([{ src, ...extra }], server, fetcher)
    expect(await resolve(png)).toEqual({ light: png, dark: png })
    expect(await resolve(png, { mimeType: 'image/svg+xml' })).toBeUndefined()
    expect(await resolve('data:image/png;base64,PHN2Zz48L3N2Zz4=')).toBeUndefined()
    for (const src of [
      'javascript:alert(1)',
      'file:///C:/secret.png',
      'http://mcp.example.com/icon.png',
      'https://tracker.example.net/icon.png',
      'https://user:pass@mcp.example.com/icon.png'
    ])
      expect(await resolve(src)).toBeUndefined()
    expect(fetcher).not.toHaveBeenCalled()
    expect(await resolve('https://static.example.com/icon.png')).toEqual({ light: png, dark: png })
    expect(fetcher).toHaveBeenCalledWith(
      'https://static.example.com/icon.png',
      expect.objectContaining({ credentials: 'omit', redirect: 'error' })
    )
    expect(JSON.stringify(fetcher.mock.calls[0][1])).not.toMatch(/authorization|cookie/i)
    expect(await resolveMcpIcon([{ src: 'https://mcp.example.com/a.png' }])).toBeUndefined()
    const huge = vi.fn(async () => new Response(Buffer.concat([PNG, Buffer.alloc(60_000)])))
    expect(
      await resolveMcpIcon([{ src: 'https://mcp.example.com/big.png' }], server, huge)
    ).toBeUndefined()
  })
})
