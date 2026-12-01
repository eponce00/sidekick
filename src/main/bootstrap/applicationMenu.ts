import { Menu, type MenuItemConstructorOptions } from 'electron'
import type { AppCommand } from '../../shared/appCommands'
import { shortcutAccelerator } from '../../shared/keyboardShortcuts'

export type ApplicationMenuActions = Record<
  AppCommand | 'check-for-updates' | 'text-larger' | 'text-smaller' | 'text-reset',
  () => void
>

export function applicationMenuTemplate(
  platform: NodeJS.Platform,
  applicationName: string,
  actions: ApplicationMenuActions
): MenuItemConstructorOptions[] {
  const fileMenu: MenuItemConstructorOptions = {
    label: 'File',
    submenu: [
      {
        label: 'New Chat',
        accelerator: shortcutAccelerator('new-chat'),
        click: actions['new-chat']
      },
      {
        label: 'Open Project…',
        accelerator: shortcutAccelerator('open-project'),
        click: actions['open-project']
      },
      ...(platform === 'darwin'
        ? [{ type: 'separator' as const }, { role: 'close' as const }]
        : [
            { type: 'separator' as const },
            {
              label: 'Settings…',
              accelerator: shortcutAccelerator('open-settings', 'windows'),
              click: actions['open-settings']
            },
            { type: 'separator' as const },
            { role: 'quit' as const }
          ])
    ]
  }

  const helpShortcutsItem: MenuItemConstructorOptions = {
    label: 'Keyboard Shortcuts…',
    accelerator: shortcutAccelerator('show-shortcuts'),
    click: actions['show-shortcuts']
  }

  const commonMenus: MenuItemConstructorOptions[] = [
    fileMenu,
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        // The text-size setting rather than Chromium's zoom, so the two never stack.
        { label: 'Larger Text', accelerator: 'CommandOrControl+=', click: actions['text-larger'] },
        {
          label: 'Smaller Text',
          accelerator: 'CommandOrControl+-',
          click: actions['text-smaller']
        },
        { label: 'Actual Size', accelerator: 'CommandOrControl+0', click: actions['text-reset'] },
        { type: 'separator' },
        {
          role: 'togglefullscreen',
          accelerator: platform === 'darwin' ? 'Ctrl+Command+F' : 'F11'
        }
      ]
    },
    { role: 'windowMenu' }
  ]

  if (platform !== 'darwin') {
    return [
      ...commonMenus,
      {
        label: 'Help',
        submenu: [
          helpShortcutsItem,
          { type: 'separator' },
          { label: 'Check for Updates…', click: actions['check-for-updates'] },
          { type: 'separator' },
          { role: 'about' }
        ]
      }
    ]
  }

  return [
    {
      label: applicationName,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: 'Settings…',
          accelerator: shortcutAccelerator('open-settings', 'macos'),
          click: actions['open-settings']
        },
        { type: 'separator' },
        { label: 'Check for Updates…', click: actions['check-for-updates'] },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    ...commonMenus,
    { label: 'Help', role: 'help', submenu: [helpShortcutsItem] }
  ]
}

export function installApplicationMenu(
  platform: NodeJS.Platform,
  applicationName: string,
  actions: ApplicationMenuActions
): void {
  const template = applicationMenuTemplate(platform, applicationName, actions)
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
