import { describe, expect, it } from 'vitest'
import { conversationToMarkdown } from './conversationMarkdown'

describe('conversationToMarkdown', () => {
  it('writes both sides with one line per tool call and leaves out what is not the chat', () => {
    const markdown = conversationToMarkdown(
      'Fix the build',
      [
        {
          role: 'user',
          content:
            'Why does it fail?\n<sidekick_goal_contract trust="app-policy" goal_id="g">secret policy</sidekick_goal_contract>',
          attachments: [{ id: 'a', kind: 'file', name: 'build.log' }]
        },
        {
          role: 'agent',
          content: 'It was a missing import.',
          segments: [
            { type: 'thinking', content: 'hidden reasoning' },
            {
              type: 'tool',
              tool: {
                title: 'Run command',
                presentation: { kind: 'command', title: 'Read https://x.test/a?token=abc' },
                command: 'curl -H "Authorization: Bearer sk-secret"',
                output: 'raw output',
                status: 'error'
              }
            },
            { type: 'text', content: 'It was a missing import.' }
          ]
        },
        { role: 'system', content: 'Notice' }
      ],
      new Date('2026-01-02T03:04:05Z')
    )

    expect(markdown).toBe(
      [
        '# Fix the build',
        '_Exported from SideKick on 2026-01-02._',
        '## You\n\nWhy does it fail?\n\n_Attached: build.log_',
        '## SideKick\n\n- Read https://x.test/a (failed)\n\nIt was a missing import.'
      ].join('\n\n') + '\n'
    )
  })
})
