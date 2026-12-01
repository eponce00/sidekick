import { BrowserWindow, clipboard, ipcMain, Notification } from 'electron'
import icon from '../../../resources/icon.png?asset'
import { isConversationNotificationsMuted } from '../services/conversationActions'
import { getDb } from './state'
import {
  normalizeDesktopNotificationBody,
  type DesktopNotificationRequest
} from '../../shared/desktopNotifications'

/** The user muted this chat, so a finished reply or a failure stays quiet. */
function isChatMuted(conversationId: unknown): boolean {
  if (typeof conversationId !== 'string' || !conversationId) return false
  try {
    return isConversationNotificationsMuted(getDb(), conversationId)
  } catch {
    return false
  }
}

export function registerWindowHandlers(): void {
  ipcMain.handle('clipboard:writeText', (_event, text: string) => {
    if (typeof text !== 'string' || text.length > 4_000_000) {
      return { success: false, error: 'Clipboard text is invalid or too large' }
    }
    try {
      clipboard.writeText(text)
      return { success: true }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Could not write to clipboard'
      }
    }
  })

  // Window control handlers for custom title bar
  ipcMain.on('window:minimize', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    window?.minimize()
  })

  ipcMain.on('window:maximize', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window?.isMaximized()) {
      window.unmaximize()
    } else {
      window?.maximize()
    }
  })

  ipcMain.on('window:close', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    window?.close()
  })

  ipcMain.handle('window:isMaximized', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    return window?.isMaximized() ?? false
  })

  ipcMain.handle('window:isFullScreen', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    return window?.isFullScreen() ?? false
  })

  ipcMain.handle('notification:show', (event, request: DesktopNotificationRequest) => {
    if (!Notification.isSupported()) return { ok: false, error: 'Notifications are not supported' }
    const mainWindow = BrowserWindow.fromWebContents(event.sender)
    if (request?.needsUser !== true && isChatMuted(request?.conversationId)) {
      return { ok: true, muted: true }
    }
    const notification = new Notification({
      title: 'SideKick',
      body: normalizeDesktopNotificationBody(request?.body),
      silent: request?.silent !== false,
      icon: process.platform === 'darwin' ? undefined : icon
    })
    const conversationId =
      typeof request?.conversationId === 'string' && request.conversationId.length <= 100
        ? request.conversationId
        : null
    notification.on('click', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
      // Focusing alone lands the user wherever they last were; the reason
      // they clicked is the conversation that just finished.
      if (conversationId) mainWindow.webContents.send('app:openConversation', conversationId)
    })
    notification.on('failed', (_event, error) => {
      console.warn('[Notification] Native notification failed:', error)
    })
    notification.show()
    return { ok: true }
  })
}
