import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { McpClientManager } from './mcpClientManager'
import { McpOAuthSessionStore } from './mcpOAuth'
import { ConnectorCredentialStore } from './connectorCredentialStore'
import { createCatalogMcpConfig } from '../../shared/connectorCatalog'

// Exercise the SDK transport, dynamic client registration and loopback callback for real.
// Only the remote service and the user's browser are simulated.
// `ownApp` models Slack: no dynamic registration, and a confidential client is required.
async function fixture({ ownApp = false } = {}) {
  let origin = ''
  const tokenRequests: URLSearchParams[] = []
  let revoked = false
  let challenge = ''
  const calls: string[] = []
  const server = createServer(async (req, res) => {
    const path = new URL(req.url!, origin).pathname
    const send = (value: unknown, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
    }
    let raw = ''
    for await (const chunk of req) raw += chunk
    if (path.startsWith('/.well-known/oauth-protected-resource')) {
      return send({ resource: origin + '/mcp', authorization_servers: [origin] })
    }
    if (path === '/.well-known/oauth-authorization-server') {
      return send({
        issuer: origin,
        authorization_endpoint: origin + '/authorize',
        token_endpoint: origin + '/token',
        ...(ownApp ? {} : { registration_endpoint: origin + '/register' }),
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: [ownApp ? 'client_secret_post' : 'none']
      })
    }
    if (path === '/register') return send({ ...JSON.parse(raw), client_id: 'fixture' }, 201)
    if (path === '/token') {
      const form = new URLSearchParams(raw)
      tokenRequests.push(form)
      if (
        ownApp &&
        (form.get('client_id') !== 'own-app' || form.get('client_secret') !== 'app-secret')
      )
        return send({ error: 'invalid_client' }, 401)
      if (form.get('grant_type') === 'refresh_token')
        return send({ error: 'invalid_grant', error_description: 'sensitive-detail' }, 400)
      if (
        !challenge ||
        form.get('code') !== 'fixture-code' ||
        createHash('sha256')
          .update(form.get('code_verifier') ?? '')
          .digest('base64url') !== challenge
      )
        return send({ error: 'invalid_grant' }, 400)
      return send({
        access_token: 'fixture-access',
        refresh_token: 'fixture-refresh',
        token_type: 'Bearer'
      })
    }
    if (path !== '/mcp') return send({}, 404)
    if (req.method !== 'POST') return send({}, 405)
    if (revoked || req.headers.authorization !== 'Bearer fixture-access') {
      res.setHeader(
        'WWW-Authenticate',
        'Bearer resource_metadata="' + origin + '/.well-known/oauth-protected-resource/mcp"'
      )
      return send({}, 401)
    }
    const { id, method, params } = JSON.parse(raw)
    if (id === undefined) return res.writeHead(202).end()
    const result = (result: unknown) => send({ jsonrpc: '2.0', id, result })
    if (method === 'initialize')
      return result({
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'fixture', version: '1' }
      })
    if (method === 'tools/list')
      return result({
        tools: ['searchJiraIssuesUsingJql', 'getConfluencePage'].map((name) => ({
          name,
          inputSchema: { type: 'object' }
        }))
      })
    if (method === 'tools/call') {
      calls.push(params.name)
      return result({
        content: [{ type: 'text', text: params.arguments.jql ?? params.arguments.pageId }]
      })
    }
    return send({}, 400)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing fixture address')
  origin = 'http://127.0.0.1:' + address.port
  const config = {
    ...createCatalogMcpConfig('atlassian', []),
    catalogId: undefined,
    url: origin + '/mcp'
  }
  let saved: Record<string, string> = {}
  const sessions = new McpOAuthSessionStore(
    new ConnectorCredentialStore(
      {
        isAvailable: () => true,
        encrypt: (value) => Buffer.from(value),
        decrypt: (value) => Buffer.from(value).toString()
      },
      {
        read: () => ({ ...saved }),
        write: (next) => {
          saved = next
        }
      }
    )
  )
  const consent = vi.fn(async (url: string) => {
    const query = new URL(url).searchParams
    challenge = query.get('code_challenge')!
    const callback = new URL(query.get('redirect_uri')!)
    callback.searchParams.set('state', query.get('state')!)
    callback.searchParams.set('code', 'fixture-code')
    const response = await fetch(callback)
    await response.text()
  })
  const close = () => {
    server.close()
    server.closeAllConnections()
  }
  return {
    config,
    sessions,
    saved: () => JSON.stringify(saved),
    tokenRequests,
    calls,
    consent,
    close,
    revoke: () => {
      revoked = true
    }
  }
}

describe('MCP HTTP OAuth lifecycle', () => {
  it('starts a fresh transport after consent, lists and calls both tools, and stops on a revoked refresh token', async () => {
    const f = await fixture()
    const manager = new McpClientManager(undefined, () => f.sessions, f.consent)
    try {
      await manager.sync([f.config])
      expect(manager.snapshot()[0].status).toBe('needs_auth')
      await Promise.all([manager.authenticate('atlassian'), manager.authenticate('atlassian')])
      expect(f.consent).toHaveBeenCalledTimes(1)
      expect((await manager.listTools()).statuses[0]).toMatchObject({
        status: 'connected',
        toolCount: 2
      })
      await expect(
        manager.callTool('atlassian', 'searchJiraIssuesUsingJql', { jql: 'project = TEST' })
      ).resolves.toMatchObject({ content: [{ text: 'project = TEST' }] })
      await expect(
        manager.callTool('atlassian', 'getConfluencePage', { pageId: '42' })
      ).resolves.toMatchObject({ content: [{ text: '42' }] })
      f.revoke()
      await expect(
        manager.callTool('atlassian', 'getConfluencePage', { pageId: '42' })
      ).rejects.toThrow('Reconnect')
      await manager.sync([f.config])
      expect(manager.snapshot()[0]).toMatchObject({
        status: 'auth_expired',
        events: ['approved', 'needs_auth', 'oauth_started', 'oauth_completed', 'refresh_failed']
      })
      expect(f.consent).toHaveBeenCalledTimes(1)
      expect(f.calls).toHaveLength(2)
      expect(JSON.stringify(manager.snapshot())).not.toMatch(
        /fixture-(access|refresh|code)|sensitive-detail/
      )
    } finally {
      await manager.close()
      f.close()
    }
  })

  it('stops a pending callback on removal and cannot restore a stale connection', async () => {
    const f = await fixture()
    const opened = vi.fn(async (_url: string) => undefined)
    const manager = new McpClientManager(undefined, () => f.sessions, opened)
    try {
      await manager.sync([f.config])
      const signIn = manager.authenticate('atlassian')
      const rejected = expect(signIn).rejects.toThrow('Sign-in didn’t finish')
      await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce(), { timeout: 5000 })
      expect(manager.snapshot()[0].status).toBe('authenticating')
      const url = new URL(opened.mock.calls[0][0])
      const callback = url.searchParams.get('redirect_uri')!
      await manager.sync([])
      await rejected
      expect(manager.snapshot()).toEqual([])
      await expect(fetch(callback)).rejects.toThrow()
      expect(await f.sessions.providerForExistingSession(f.config)).toBeUndefined()
    } finally {
      await manager.close()
      f.close()
    }
  })

  it('signs in with the user’s own OAuth app on its exact callback when the server cannot register one', async () => {
    const f = await fixture({ ownApp: true })
    const probe = createServer()
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
    const port = (probe.address() as { port: number }).port
    await new Promise((resolve) => probe.close(resolve))
    const redirectUrl = `http://localhost:${port}/callback`
    const config = {
      ...f.config,
      oauthClient: { clientId: 'own-app', hasClientSecret: true, redirectUrl }
    }
    const manager = new McpClientManager(undefined, () => f.sessions, f.consent, {
      isApproved: () => true,
      identity: (value) => JSON.stringify(value),
      environment: () => ({}),
      oauthClientSecret: () => 'app-secret'
    })
    try {
      await manager.sync([config])
      await manager.authenticate('atlassian')
      expect((await manager.listTools()).statuses[0].status).toBe('connected')
      expect(new URL(f.consent.mock.calls[0][0]).searchParams.get('client_id')).toBe('own-app')
      expect(f.tokenRequests[0].get('redirect_uri')).toBe(redirectUrl)
      expect(f.saved()).not.toContain('app-secret')
    } finally {
      await manager.close()
      f.close()
    }
  })

  it('cleans an abandoned flow and can retry after restart', async () => {
    const f = await fixture()
    const manager = new McpClientManager(
      undefined,
      () => f.sessions,
      async () => undefined,
      undefined,
      600
    )
    const restarted = new McpClientManager(undefined, () => f.sessions, f.consent)
    try {
      await manager.sync([f.config])
      await expect(manager.authenticate('atlassian')).rejects.toThrow(/timed out/)
      await manager.sync([f.config])
      expect(manager.snapshot()[0]).toMatchObject({
        status: 'auth_failed',
        events: expect.arrayContaining(['oauth_timeout'])
      })
      await manager.close()
      await restarted.sync([f.config])
      expect(restarted.snapshot()[0].status).toBe('needs_auth')
      await restarted.authenticate('atlassian')
      expect((await restarted.listTools()).statuses[0].status).toBe('connected')
    } finally {
      await manager.close()
      await restarted.close()
      f.close()
    }
  })
})
