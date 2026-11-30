import { describe, expect, it } from 'vitest'
import {
  isSecureMcpUrl,
  joinCommandLine,
  mcpConfigFromInput,
  mcpToolRisk,
  splitCommandLine,
  validateMcpServerConfig
} from './mcp'
import type { McpServerConfig } from './types'

describe('MCP connector policy', () => {
  it('requires encrypted transport off the loopback interface', () => {
    expect(isSecureMcpUrl('https://connect.example.com/mcp')).toBe(true)
    expect(isSecureMcpUrl('http://localhost:3000/mcp')).toBe(true)
    expect(isSecureMcpUrl('http://127.0.0.1:3000/mcp')).toBe(true)
    expect(isSecureMcpUrl('http://connect.example.com/mcp')).toBe(false)
    expect(
      validateMcpServerConfig({
        id: 'slack',
        name: 'Slack',
        transport: 'streamable-http',
        url: 'http://connect.example.com/mcp',
        authentication: 'oauth',
        approvalMode: 'prompt',
        enabled: true
      })
    ).toContain('HTTPS')
  })

  it('only lowers risk for explicitly opted-in, narrowly annotated reads', () => {
    const base = {
      serverId: 'jira',
      serverName: 'Jira',
      name: 'search',
      inputSchema: {}
    }
    expect(
      mcpToolRisk({ ...base, annotations: { readOnlyHint: true }, approvalMode: 'prompt' })
    ).toBe('network')
    expect(
      mcpToolRisk({ ...base, annotations: { readOnlyHint: true }, approvalMode: 'reads-auto' })
    ).toBe('read')
    expect(
      mcpToolRisk({
        ...base,
        annotations: { readOnlyHint: true, openWorldHint: true },
        approvalMode: 'reads-auto'
      })
    ).toBe('network')
  })
})

describe('a connector from pasted text', () => {
  it('reads a web address as remote and anything else as a program, naming each', () => {
    expect(mcpConfigFromInput('https://mcp.deepwiki.com/mcp', [])).toMatchObject({
      id: 'deepwiki',
      name: 'Deepwiki',
      transport: 'streamable-http',
      authentication: 'none'
    })
    const local = mcpConfigFromInput(
      'npx -y @modelcontextprotocol/server-filesystem "C:\\My Projects\\demo"',
      [{ id: 'filesystem' } as McpServerConfig]
    )
    expect(local).toMatchObject({
      id: 'filesystem-2',
      name: 'Filesystem',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\My Projects\\demo']
    })
    expect(mcpConfigFromInput('https://not a url', [])).toBeNull()
  })

  it('names a connector at a numeric, local or multi-part address by what tells it apart', () => {
    const named = (url: string) => mcpConfigFromInput(url, [])?.name
    expect(named('http://localhost:3000/mcp')).toBe('Localhost 3000')
    expect(named('http://127.0.0.1:3000/mcp')).toBe('127.0.0.1 3000')
    expect(named('http://[::1]:8000/mcp')).toBe('::1 8000')
    expect(named('https://mcp.example.co.uk/mcp')).toBe('Example')
  })

  it('writes a command line that reads back as the same arguments', () => {
    const parts = ['node', 'C:\\My Dir\\', '', `it's "quoted"`, '--flag=1']
    expect(splitCommandLine(joinCommandLine(parts))).toEqual(parts)
  })
})
