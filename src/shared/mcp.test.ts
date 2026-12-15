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
  it.each([
    'https://mcp.atlassian.com/v1/sse',
    'https://mcp.atlassian.com/v2/mcp?tools=all',
    'https://mcp.atlassian.com/v1/mcp/authv2',
    '{"mcp":{"atlassian":{"type":"local","command":["npx","-y","mcp-remote","https://mcp.atlassian.com/v2/mcp"]}}}',
    '{"command":"npx","args":["mcp-remote","https://mcp.atlassian.com/v1/sse"]}',
    'npx -y mcp-remote https://mcp.atlassian.com/v2/mcp --transport http-first',
    'npx.cmd -y mcp-remote@latest "https://mcp.atlassian.com/v1/sse"'
  ])('uses native catalog OAuth for %s', (input) => {
    expect(mcpConfigFromInput(input, [])).toMatchObject({
      id: 'atlassian',
      catalogId: 'atlassian',
      authentication: 'oauth',
      transport: 'streamable-http',
      url: 'https://mcp.atlassian.com/v1/mcp/authv2'
    })
  })

  it.each([
    'https://mcp.atlassian.com.example.org/v2/mcp',
    'https://mcp.atlassian.com@other.example/v2/mcp',
    'https://other.example/?url=https://mcp.atlassian.com/v1/sse',
    'npx -y mcp-remote https://other.example/mcp',
    'npx -y mcp-remote https://other.example/mcp --header https://mcp.atlassian.com/v2/mcp',
    'node different-client.js https://mcp.atlassian.com/v2/mcp'
  ])('does not claim a different target as official: %s', (input) => {
    expect(mcpConfigFromInput(input, [])).not.toHaveProperty('catalogId')
  })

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
