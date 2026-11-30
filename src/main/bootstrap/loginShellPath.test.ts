import { describe, expect, it } from 'vitest'
import { applyLoginShellPath, parseLoginShellPath } from './loginShellPath'

describe('applyLoginShellPath', () => {
  it('puts the login shell PATH ahead of the bare one and ignores profile chatter', async () => {
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', SHELL: '/bin/zsh' }
    await applyLoginShellPath(env, {
      platform: 'linux',
      run: async () =>
        'welcome\n__SIDEKICK_PATH_START__/home/u/.nvm/bin:/usr/bin__SIDEKICK_PATH_END__bye'
    })
    expect(env.PATH).toBe('/home/u/.nvm/bin:/usr/bin:/bin')
  })

  it('keeps starting when the shell fails, and leaves Windows alone', async () => {
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin' }
    await applyLoginShellPath(env, {
      platform: 'darwin',
      run: async () => {
        throw new Error('timed out')
      }
    })
    expect(env.PATH?.startsWith('/usr/bin:')).toBe(true)
    expect(env.PATH).toContain('/opt/homebrew/bin')
    const windows: NodeJS.ProcessEnv = { PATH: 'C:\\bin' }
    await applyLoginShellPath(windows, { platform: 'win32' })
    expect(windows.PATH).toBe('C:\\bin')
    expect(parseLoginShellPath('no markers')).toBeNull()
  })
})
