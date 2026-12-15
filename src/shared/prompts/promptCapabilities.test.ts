import { describe, expect, it } from 'vitest'
import { getAgentToolDefinitions } from '../agentToolCatalog'
import { capabilitiesFromTools, detectHostPlatform } from './promptCapabilities'

it('recognizes MCP before the first search and respects capability restrictions', () => {
  const options = {
    surface: 'conversation' as const,
    mcpDirectory: [{ server: 'Paper', tools: ['find_note'] }]
  }
  const initial = capabilitiesFromTools(getAgentToolDefinitions(options))
  expect(initial.availableToolNames).toContain('search_tools')
  expect(initial.mcp).toBe(true)
  expect(capabilitiesFromTools(getAgentToolDefinitions({ ...options, capabilities: [] })).mcp).toBe(
    false
  )
})

describe('prompt host platform', () => {
  it('normalizes Node and browser platform identities', () => {
    expect(detectHostPlatform('win32')).toBe('windows')
    expect(detectHostPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe('macos')
    expect(detectHostPlatform('X11; Linux x86_64')).toBe('linux')
  })
})
