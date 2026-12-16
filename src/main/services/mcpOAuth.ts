import { createServer, type Server } from 'http'
import { randomBytes } from 'crypto'
import type {
  OAuthClientProvider,
  OAuthDiscoveryState
} from '@modelcontextprotocol/sdk/client/auth.js'
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens
} from '@modelcontextprotocol/sdk/shared/auth.js'
import { isSecureMcpUrl } from '../../shared/mcp'
import type { McpHttpServerConfig } from '../../shared/types'
import { PRODUCT_IDENTITY } from '../../shared/productIdentity'
import packageMetadata from '../../../package.json'
import { ConnectorCredentialStore } from './connectorCredentialStore'

interface McpOAuthBundle {
  version: 1
  redirectUrl?: string
  clientInformation?: OAuthClientInformationMixed
  tokens?: OAuthTokens
  endpoint?: string
  discoveryState?: OAuthDiscoveryState
}

export interface McpOAuthCallback {
  redirectUrl: string
  state: string
  waitForCode(): Promise<string>
  close(): Promise<void>
}

const CALLBACK_TIMEOUT_MS = 3 * 60_000

function credentialId(serverId: string): string {
  return `mcp-oauth:${serverId}`
}

function emptyBundle(): McpOAuthBundle {
  return { version: 1 }
}

function parseBundle(value: string | undefined): McpOAuthBundle {
  if (!value) return emptyBundle()
  try {
    const parsed = JSON.parse(value) as Partial<McpOAuthBundle>
    return parsed && parsed.version === 1 ? (parsed as McpOAuthBundle) : emptyBundle()
  } catch {
    return emptyBundle()
  }
}

function callbackPage(title: string, message: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#111;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}main{max-width:420px;padding:32px;text-align:center}p{color:#aaa;line-height:1.5}</style></head><body><main><h1>${title}</h1><p>${message}</p></main></body></html>`
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    if (!server.listening) return resolve()
    server.close(() => resolve())
  })
}

/**
 * RFC 8252 loopback callback: loopback-only bind, PKCE state validation, and a random port
 * unless the user's own OAuth app registered an exact callback URL.
 */
export async function createMcpOAuthCallback(
  timeoutMs = CALLBACK_TIMEOUT_MS,
  fixedRedirectUrl?: string
): Promise<McpOAuthCallback> {
  const fixed = fixedRedirectUrl ? new URL(fixedRedirectUrl) : undefined
  const callbackPath = fixed?.pathname ?? '/oauth/callback'
  const state = randomBytes(32).toString('base64url')
  let resolveCode!: (code: string) => void
  let rejectCode!: (error: Error) => void
  let settled = false
  const code = new Promise<string>((resolve, reject) => {
    resolveCode = resolve
    rejectCode = reject
  })
  // A rejection can arrive before the transport has reported the OAuth challenge.
  void code.catch(() => undefined)
  const server = createServer((request, response) => {
    const headers = {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    }
    let requestUrl: URL
    try {
      requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1')
    } catch {
      // Any local process can send a target such as "//", which does not parse.
      response.writeHead(400, headers).end('Bad request')
      return
    }
    if (request.method !== 'GET' || requestUrl.pathname !== callbackPath) {
      response.writeHead(404, headers).end('Not found')
      return
    }
    if (requestUrl.searchParams.get('state') !== state) {
      response
        .writeHead(400, headers)
        .end(callbackPage('Sign-in rejected', 'The authorization state did not match.'))
      return
    }
    const oauthError = requestUrl.searchParams.get('error')
    if (oauthError) {
      settled = true
      response
        .writeHead(400, headers)
        .end(callbackPage('Sign-in cancelled', 'SideKick did not receive authorization.'))
      rejectCode(new Error('OAuth sign-in was declined or cancelled.'))
      void closeServer(server)
      return
    }
    const authorizationCode = requestUrl.searchParams.get('code')
    if (!authorizationCode) {
      settled = true
      response
        .writeHead(400, headers)
        .end(callbackPage('Sign-in incomplete', 'No authorization code was returned.'))
      rejectCode(new Error('OAuth callback did not return a code.'))
      void closeServer(server)
      return
    }
    settled = true
    response
      .writeHead(200, headers)
      .end(callbackPage('Authorization received', 'Return to SideKick to check the connection.'))
    resolveCode(authorizationCode)
    void closeServer(server)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(fixed ? Number(fixed.port) : 0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    await closeServer(server)
    throw new Error('Could not create the OAuth callback listener.')
  }
  const timer = setTimeout(() => {
    if (settled) return
    settled = true
    rejectCode(new Error('OAuth sign-in timed out.'))
    void closeServer(server)
  }, timeoutMs)
  return {
    redirectUrl: fixedRedirectUrl ?? `http://127.0.0.1:${address.port}/oauth/callback`,
    state,
    waitForCode: () => code.finally(() => clearTimeout(timer)),
    close: async () => {
      clearTimeout(timer)
      if (!settled) rejectCode(new Error('OAuth sign-in cancelled.'))
      settled = true
      await closeServer(server)
    }
  }
}

export class McpOAuthProvider implements OAuthClientProvider {
  private verifier?: string
  private pending?: McpOAuthBundle
  private active = true

  cancel(): void {
    this.active = false
    this.pending = undefined
    this.verifier = undefined
  }

  readonly clientMetadata: OAuthClientMetadata

  constructor(
    private readonly server: McpHttpServerConfig,
    private readonly credentials: ConnectorCredentialStore,
    readonly redirectUrl: string,
    private readonly oauthState: string,
    private readonly onAuthorization: (url: URL) => void | Promise<void>,
    private readonly clientSecret?: string
  ) {
    // A killed browser flow must leave no partial registration or verifier on disk.
    if (oauthState) this.pending = { version: 1, endpoint: server.url, redirectUrl }
    this.clientMetadata = {
      redirect_uris: [redirectUrl],
      token_endpoint_auth_method: clientSecret ? 'client_secret_post' : 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_name: PRODUCT_IDENTITY.productName,
      software_id: PRODUCT_IDENTITY.appId,
      software_version: packageMetadata.version
    }
  }

  private async bundle(): Promise<McpOAuthBundle> {
    if (this.pending) return this.pending
    const bundle = parseBundle(await this.credentials.get(credentialId(this.server.id)))
    return this.active &&
      bundle.endpoint === this.server.url &&
      bundle.redirectUrl === this.redirectUrl
      ? bundle
      : emptyBundle()
  }

  private update(updater: (bundle: McpOAuthBundle) => McpOAuthBundle): Promise<void> {
    if (this.pending) {
      this.pending = updater(this.pending)
      return Promise.resolve()
    }
    return this.credentials.modify(credentialId(this.server.id), async (current) => {
      const bundle = parseBundle(current)
      if (
        !this.active ||
        bundle.endpoint !== this.server.url ||
        bundle.redirectUrl !== this.redirectUrl
      )
        throw new Error('OAuth session changed.')
      return JSON.stringify(updater(bundle))
    })
  }

  state(): string {
    return this.oauthState
  }

  /** The user's own OAuth app, which replaces dynamic registration. */
  private get preRegistered(): OAuthClientInformationMixed | undefined {
    const clientId = this.server.oauthClient?.clientId
    if (!clientId) return undefined
    // The SDK picks the token endpoint method the server supports, such as Slack's
    // client_secret_post.
    return this.clientSecret
      ? { client_id: clientId, client_secret: this.clientSecret }
      : { client_id: clientId }
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    return this.preRegistered ?? (await this.bundle()).clientInformation
  }

  saveClientInformation(clientInformation: OAuthClientInformationMixed): Promise<void> {
    // The secret stays in its own encrypted record, never in the token bundle.
    if (this.preRegistered) return Promise.resolve()
    return this.update((bundle) => ({ ...bundle, clientInformation }))
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    return (await this.bundle()).tokens
  }

  saveTokens(tokens: OAuthTokens): Promise<void> {
    this.verifier = undefined
    if (this.pending) {
      const bundle = { ...this.pending, tokens }
      this.pending = undefined
      return this.credentials.set(credentialId(this.server.id), JSON.stringify(bundle))
    }
    return this.update((bundle) => ({ ...bundle, tokens }))
  }

  redirectToAuthorization(authorizationUrl: URL): void | Promise<void> {
    if (!this.active || !this.oauthState) throw new Error('OAuth refresh failed. Reconnect.')
    if (!isSecureMcpUrl(authorizationUrl.toString())) {
      throw new Error('OAuth authorization URL must use HTTPS or a loopback address.')
    }
    return this.onAuthorization(authorizationUrl)
  }

  saveCodeVerifier(codeVerifier: string): Promise<void> {
    this.verifier = codeVerifier
    return Promise.resolve()
  }

  async codeVerifier(): Promise<string> {
    const verifier = this.verifier
    if (!verifier) throw new Error('OAuth PKCE verifier is missing.')
    return verifier
  }

  saveDiscoveryState(discoveryState: OAuthDiscoveryState): Promise<void> {
    return this.update((bundle) => ({ ...bundle, discoveryState }))
  }

  async discoveryState(): Promise<OAuthDiscoveryState | undefined> {
    return (await this.bundle()).discoveryState
  }

  invalidateCredentials(
    scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'
  ): Promise<void> {
    if (scope === 'all' || scope === 'verifier') this.verifier = undefined
    if (scope === 'all')
      return this.update(({ version, endpoint, redirectUrl }) => ({
        version,
        endpoint,
        redirectUrl
      }))
    return this.update((bundle) => {
      const next = { ...bundle }
      if (scope === 'client') delete next.clientInformation
      if (scope === 'tokens') delete next.tokens
      if (scope === 'discovery') delete next.discoveryState
      return next
    })
  }
}

export class McpOAuthSessionStore {
  constructor(private readonly credentials: ConnectorCredentialStore) {}

  async providerForExistingSession(
    server: McpHttpServerConfig,
    clientSecret?: string
  ): Promise<McpOAuthProvider | undefined> {
    const bundle = parseBundle(await this.credentials.get(credentialId(server.id)))
    // Older sessions did not store the endpoint separately. Only keep a token if
    // its protected resource metadata identifies the exact same destination.
    if (
      !bundle.endpoint &&
      bundle.discoveryState?.resourceMetadata?.resource === server.url &&
      bundle.tokens?.access_token
    ) {
      const { version, clientInformation, tokens, discoveryState, redirectUrl } = bundle
      bundle.endpoint = server.url
      await this.credentials.set(
        credentialId(server.id),
        JSON.stringify({
          version,
          clientInformation,
          tokens,
          discoveryState,
          redirectUrl,
          endpoint: server.url
        })
      )
    }
    if (bundle.endpoint !== server.url) {
      if (bundle.tokens || bundle.clientInformation) await this.disconnect(server.id)
      return undefined
    }
    if (!bundle.tokens?.access_token || !bundle.redirectUrl) return undefined
    return new McpOAuthProvider(
      server,
      this.credentials,
      bundle.redirectUrl,
      '',
      () => undefined,
      clientSecret
    )
  }

  async providerForInteractiveSession(
    server: McpHttpServerConfig,
    callback: McpOAuthCallback,
    onAuthorization: (url: URL) => void | Promise<void>,
    clientSecret?: string
  ): Promise<McpOAuthProvider> {
    await this.disconnect(server.id)
    return new McpOAuthProvider(
      server,
      this.credentials,
      callback.redirectUrl,
      callback.state,
      onAuthorization,
      clientSecret
    )
  }

  disconnect(serverId: string): Promise<void> {
    return this.credentials.delete(credentialId(serverId))
  }
}
