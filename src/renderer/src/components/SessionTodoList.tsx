import { CircleCheck, Circle, CircleAlert, CircleDashed, CircleX, Spinner } from '../icons'
import type { SessionFamilyMember, SessionState, SessionStatus } from '../../../shared/sessions'
import type { TodoItem } from '../../../shared/types'
import { familyProjectTag, memberName, memberState } from '../hooks/useSessionFamily'
import { SessionChip } from './SessionChip'
import './ChatFamily.css'

type StepMark = TodoItem['status'] | 'failed' | 'waiting'

const STATUS_LABELS: Record<StepMark, string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  completed: 'Done',
  failed: 'Failed',
  waiting: 'Needs you'
}

/**
 * A delegated step is as far along as the chat doing it says. A chat that only says it is idle
 * (a finished chat once its completion is read, for one) keeps the list's own status.
 */
function delegatedMark(state: SessionState, fallback: TodoItem['status']): StepMark {
  if (state === 'done') return 'completed'
  if (state === 'failed') return 'failed'
  if (state === 'working') return 'in-progress'
  if (state === 'waiting') return 'waiting'
  return fallback
}

/** Done steps carry a check, the current one turns while someone works on it, the rest wait. */
function StepIcon({
  status,
  spinning
}: {
  status: StepMark
  spinning: boolean
}): React.JSX.Element {
  if (status === 'completed') return <CircleCheck size={16} aria-hidden="true" />
  if (status === 'failed') return <CircleX size={16} aria-hidden="true" />
  if (status === 'waiting') return <CircleAlert size={16} aria-hidden="true" />
  if (status === 'in-progress')
    return spinning ? (
      <Spinner size={16} className="icon-spin" aria-hidden="true" />
    ) : (
      <Circle size={16} aria-hidden="true" />
    )
  return <CircleDashed size={16} aria-hidden="true" />
}

/**
 * The task list the agent keeps while it works, pinned under its latest reply. A step handed to
 * another chat carries that chat's chip, so the list says at a glance which steps are waiting on
 * whom.
 */
export function SessionTodoList({
  todos,
  members,
  statuses,
  manager,
  working = false,
  onOpenChat
}: {
  todos: TodoItem[]
  members: Map<string, SessionFamilyMember>
  statuses: Map<string, SessionStatus>
  manager: SessionFamilyMember | null
  /** The chat's reply is running, so its current step is being worked on now. */
  working?: boolean
  onOpenChat: (conversationId: string) => void
}): React.JSX.Element | null {
  if (!todos.length) return null
  const steps = todos.map((todo) => {
    const member = todo.sessionId ? members.get(todo.sessionId) : undefined
    const state = member ? memberState(member, statuses) : undefined
    const mark = state ? delegatedMark(state, todo.status) : todo.status
    // A step handed to another chat turns while that chat works, whatever this one is doing.
    const spinning = mark === 'in-progress' && (member ? state === 'working' : working)
    return { todo, member, state, mark, spinning }
  })
  const done = steps.filter((step) => step.mark === 'completed').length
  const elsewhere = steps.filter((step) => step.member).length
  return (
    <section className="family-todos" aria-label="Task list">
      <ol>
        {steps.map(({ todo, member, state, mark, spinning }, index) => {
          return (
            <li key={`${todo.id}-${index}`} className={`family-todo is-${mark}`}>
              <span className="family-todo-icon" title={STATUS_LABELS[mark]}>
                <StepIcon status={mark} spinning={spinning} />
              </span>
              <span className="family-todo-copy">
                <span className="family-todo-title" title={todo.title}>
                  <span className="family-visually-hidden">{STATUS_LABELS[mark]}: </span>
                  {todo.title}
                </span>
                {member && (
                  <SessionChip
                    name={memberName(member)}
                    state={state ?? member.state}
                    showState
                    projectTag={familyProjectTag(member, manager)}
                    onOpen={() => onOpenChat(member.conversationId)}
                  />
                )}
              </span>
            </li>
          )
        })}
      </ol>
      <footer>
        {todos.length} {todos.length === 1 ? 'step' : 'steps'} · {done} done
        {elsewhere > 0 && ` · ${elsewhere} in other chats`}
      </footer>
    </section>
  )
}
