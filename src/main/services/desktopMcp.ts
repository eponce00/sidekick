import { McpClientManager } from './mcpClientManager'
import { mainProcessMcpTrust } from './mcpServerTrust'

// Chat, Settings and the control endpoint must share sign-in, refresh and disconnect.
export const desktopMcp = new McpClientManager(undefined, undefined, undefined, mainProcessMcpTrust)
