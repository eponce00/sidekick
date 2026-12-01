import { describe, expect, it } from 'vitest'
import { ipcErrorMessage } from './ipcError'

describe('ipcErrorMessage', () => {
  it('drops the channel prefix Electron adds to errors from the main process', () => {
    expect(
      ipcErrorMessage(
        new Error("Error invoking remote method 'agentRuns:startConversation': Error: No git here")
      )
    ).toBe('No git here')
  })

  it('drops a leading "Error: " and leaves other messages alone', () => {
    expect(ipcErrorMessage(new Error('Error: Disk full'))).toBe('Disk full')
    expect(ipcErrorMessage(new Error('Could not open the folder'))).toBe(
      'Could not open the folder'
    )
  })

  it('uses the fallback for a rejection that is not an Error', () => {
    expect(ipcErrorMessage('boom')).toBe('boom')
    expect(ipcErrorMessage('boom', 'Could not attach image')).toBe('Could not attach image')
  })
})
