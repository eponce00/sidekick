import { useEffect, useState } from 'react'
import { FolderOpen, Sparkles } from 'lucide-react'
import { ALL_SKILLS } from '../skills'
import type { AddedSkill } from '../../../shared/skills/added'
import { SettingsEmptyState, SettingsRow, SettingsSection, SettingsSwitch } from './SettingsLayout'

interface SkillSettingsProps {
  /** Names of added skills that are switched off. */
  disabled: string[]
  onChange: (disabled: string[]) => void
  /** The open chat's project, whose own skills are listed too. */
  projectId?: string | null
}

const BUILT_IN = ALL_SKILLS.map(({ name }) => name).join(', ')

/** Skills found on disk, each with its switch; the built-in ones are always there. */
export function SkillSettings({
  disabled,
  onChange,
  projectId
}: SkillSettingsProps): React.JSX.Element {
  const [skills, setSkills] = useState<AddedSkill[]>([])
  useEffect(() => {
    let current = true
    void window.api.skills.list(projectId ?? null).then((found) => {
      if (current) setSkills(found)
    })
    return () => {
      current = false
    }
  }, [projectId])
  const off = new Set(disabled.map((id) => id.toLowerCase()))

  return (
    <SettingsSection
      icon={Sparkles}
      title="Skills"
      description="Instructions the agent loads when a task calls for them."
      actions={
        <button
          type="button"
          className="settings-secondary-action is-small"
          onClick={() => void window.api.skills.openFolder()}
        >
          <FolderOpen size={14} aria-hidden="true" /> Open skills folder
        </button>
      }
    >
      {skills.length === 0 && (
        <SettingsEmptyState
          icon={Sparkles}
          title="No added skills"
          description={
            <>
              Put a skill&apos;s folder, the one holding its <code>SKILL.md</code>, in your skills
              folder, or in a project&apos;s <code>.agents/skills</code> or{' '}
              <code>.claude/skills</code>.
            </>
          }
        />
      )}
      {skills.map((skill) => (
        <SettingsRow
          key={`${skill.source}:${skill.directory}`}
          label={
            <>
              {skill.id}
              <em>{skill.source === 'project' ? 'This project' : 'Personal'}</em>
            </>
          }
          description={
            skill.hiddenBy
              ? `Not used: ${skill.hiddenBy === 'built-in' ? 'SideKick has a built-in skill' : 'you have a personal skill'} with this name.`
              : skill.description
          }
          disabled={Boolean(skill.hiddenBy)}
          control={
            skill.hiddenBy ? undefined : (
              <SettingsSwitch
                checked={!off.has(skill.id.toLowerCase())}
                label={`Use the ${skill.id} skill`}
                onChange={(checked) =>
                  onChange(
                    checked
                      ? disabled.filter((id) => id.toLowerCase() !== skill.id.toLowerCase())
                      : [...disabled, skill.id]
                  )
                }
              />
            )
          }
        />
      ))}
      <p className="settings-note">Built in: {BUILT_IN}.</p>
    </SettingsSection>
  )
}
