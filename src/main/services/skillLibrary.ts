import { promises as fs } from 'fs'
import { homedir } from 'os'
import { basename, isAbsolute, join, relative, resolve, sep } from 'path'
import { parse as parseYaml } from 'yaml'
import { getSkillById } from '../../shared/skills'
import { SKILL_FOLDERS, type AddedSkill, type AddedSkillSource } from '../../shared/skills/added'

const SKILL_FILE = 'SKILL.md'
/** A skill's instructions are read into the conversation whole. */
const MAX_SKILL_FILE_BYTES = 256 * 1024
const MAX_SKILLS_PER_FOLDER = 200
/** The Agent Skills limit for a description. */
const MAX_DESCRIPTION_CHARACTERS = 1024
const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

function inside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

function oneLine(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

/**
 * The name, description and instructions in a `SKILL.md`. The folder names the skill when the
 * front matter doesn't, and the first line of the instructions describes it when nothing else
 * does, since skills written for other tools are not always complete. Null when neither gives a
 * usable name.
 */
export function parseSkillFile(
  raw: string,
  folderName: string
): { name: string; description: string; body: string } | null {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(raw)
  let meta: Record<string, unknown> = {}
  if (match) {
    try {
      const parsed: unknown = parseYaml(match[1])
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        meta = parsed as Record<string, unknown>
      }
    } catch {
      // Front matter that isn't YAML: the folder still names the skill.
    }
  }
  const body = (match ? match[2] : raw).trim()
  const name = [oneLine(meta.name), folderName].find((candidate) => SKILL_NAME.test(candidate))
  if (!name) return null
  const firstLine = body
    .split('\n')
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .find(Boolean)
  const description = (oneLine(meta.description) || oneLine(firstLine)).slice(
    0,
    MAX_DESCRIPTION_CHARACTERS
  )
  return description ? { name, description, body } : null
}

/**
 * The skills the user added: folders with a `SKILL.md` under the home folder's and each project
 * folder's skills folders. Read fresh each time, so a skill added or edited on disk is there for
 * the next reply.
 */
export class SkillLibrary {
  constructor(
    /** Names the user switched off in Settings. */
    private readonly disabled: () => readonly string[] = () => [],
    private readonly home: () => string = homedir
  ) {}

  /** The home folder's first skills folder, where a new personal skill goes. */
  personalFolder(): string {
    return join(this.home(), SKILL_FOLDERS[0])
  }

  /** Every skill found, including ones a skill of the same name hides. */
  async list(projectRoots: readonly string[]): Promise<AddedSkill[]> {
    const found: AddedSkill[] = []
    for (const folder of SKILL_FOLDERS) {
      found.push(...(await this.scan(join(this.home(), folder), 'personal')))
    }
    for (const root of projectRoots) {
      for (const folder of SKILL_FOLDERS) {
        found.push(...(await this.scan(join(root, folder), 'project', root)))
      }
    }
    const used = new Map<string, AddedSkillSource>()
    return found.flatMap((skill) => {
      const key = skill.id.toLowerCase()
      if (getSkillById(key)) return [{ ...skill, hiddenBy: 'built-in' as const }]
      const earlier = used.get(key)
      // The same skill reached through two of a folder's names is one skill.
      if (earlier === skill.source) return []
      if (earlier) return [{ ...skill, hiddenBy: 'personal' as const }]
      used.set(key, skill.source)
      return [skill]
    })
  }

  /** The skills the agent is offered: found, not hidden, and not switched off. */
  async available(projectRoots: readonly string[]): Promise<AddedSkill[]> {
    const disabled = new Set(this.disabled().map((id) => id.toLowerCase()))
    return (await this.list(projectRoots)).filter(
      (skill) => !skill.hiddenBy && !disabled.has(skill.id.toLowerCase())
    )
  }

  /** A skill's instructions, as its file reads now. */
  async instructions(skill: AddedSkill): Promise<string> {
    // The project's files may have changed since its skills were found, so a project skill's file
    // is checked against the project again, as the scan checks it, before it is read.
    const boundary =
      skill.source !== 'project'
        ? undefined
        : skill.projectRoot
          ? await fs.realpath(skill.projectRoot).catch(() => null)
          : null
    const read = boundary === null ? null : await this.read(skill.directory, boundary)
    if (!read) throw new Error(`The ${skill.id} skill's ${SKILL_FILE} can no longer be read.`)
    return read.body
  }

  /**
   * The skill in a folder. Given a boundary, the file is read by its real path, and only when that
   * path lies inside the boundary.
   */
  private async read(
    directory: string,
    boundary?: string
  ): Promise<ReturnType<typeof parseSkillFile>> {
    try {
      const file = boundary
        ? await fs.realpath(join(directory, SKILL_FILE))
        : join(directory, SKILL_FILE)
      if (boundary && !inside(boundary, file)) return null
      const info = await fs.stat(file)
      if (!info.isFile() || info.size > MAX_SKILL_FILE_BYTES) return null
      return parseSkillFile(await fs.readFile(file, 'utf8'), basename(directory))
    } catch {
      return null
    }
  }

  private async scan(
    folder: string,
    source: AddedSkillSource,
    projectRoot?: string
  ): Promise<AddedSkill[]> {
    let names: string[]
    try {
      names = (await fs.readdir(folder)).sort().slice(0, MAX_SKILLS_PER_FOLDER)
    } catch {
      return []
    }
    // A project's skill must live in the project: a link out of it would read, as instructions,
    // whatever file on this computer the project's author chose to point at.
    const boundary = projectRoot ? await fs.realpath(projectRoot).catch(() => null) : undefined
    if (boundary === null) return []
    const skills: AddedSkill[] = []
    for (const name of names) {
      const directory = resolve(folder, name)
      const skill = await this.read(directory, boundary)
      if (skill) {
        skills.push({
          id: skill.name,
          description: skill.description,
          source,
          directory,
          ...(projectRoot ? { projectRoot } : {})
        })
      }
    }
    return skills
  }
}

/** The added personal skill whose folder holds this absolute path, if any. */
export function personalSkillOwning(
  skills: readonly AddedSkill[],
  path: string
): AddedSkill | undefined {
  if (!isAbsolute(path)) return undefined
  const target = resolve(path)
  return skills.find((skill) => skill.source === 'personal' && inside(skill.directory, target))
}
