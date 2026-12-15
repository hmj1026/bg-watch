/**
 * bg-watch's drawings: the band above the prompt and the pane. Each takes the
 * state already read and the actions to run on a press, so it draws and
 * nothing else.
 */
import type { AgentInfo, EngineInterface, UiPressArgument } from 'claude-code'

import type { AgentRow, Job, ViewState } from '../types'
import {
  EMPTY_TALLY,
  GAP,
  TONE_COLOR,
  TONE_GLYPH,
  focusJob,
  fit,
  hasHistory,
  isDone,
  isFinishedAgentStatus,
  isLive,
  jobFigures,
  mark,
  nameOf,
  rowParts,
  shortEffort,
  shortModel,
  tallyOf,
  toneOf,
  totalsParts,
} from './layout'
import type { Figure, Totals, Tone } from './layout'
import { cells, elapsed, tokens } from './parse'

type EngineKit = ReturnType<EngineInterface['ui']['resolve']>
type ButtonProps = Parameters<EngineKit['Button']>[0]

/**
 * What bg-watch asks of a Button. `plain`: any other is drawn as `[ … ]`, four
 * cells a full-width row has no room for, and wraps. `onPress` returns its
 * work: what runs after the press settled is not the person's to the engine,
 * which leaves a pane opened so undrawn below 144 columns.
 */
type PaneButtonProps = Omit<ButtonProps, 'plain' | 'onPress'> & {
  plain: true
  onPress: (press: UiPressArgument) => Promise<unknown>
}
type Kit = Omit<EngineKit, 'Button'> & { Button: (props: PaneButtonProps) => ReturnType<EngineKit['Button']> }

/** What a press runs, returned to `onPress` (PaneButtonProps). */
export type Actions = {
  togglePane: () => Promise<void>
  toggle: (id: string) => Promise<void>
  stop: (id: string) => Promise<void>
  copy: (text: string, press: UiPressArgument) => Promise<void>
  viewAgent: (id: string) => Promise<void>
  back: () => Promise<void>
  clear: () => Promise<void>
  close: () => Promise<void>
}

export type Snapshot = {
  jobs: readonly Job[]
  agents: readonly AgentRow[]
  roster: ReadonlyMap<string, AgentInfo>
  totals: Totals
  view: ViewState
  viewingAgent?: string
  paneOpen: boolean
  now: number
  staleMs: number
  recentFailMs: number
}

/** A section a person can fold: its id in `ViewState.collapsed`. */
export const SECTION = { jobs: 'jobs', jobsDone: 'jobs-done', agents: 'agents', agentsDone: 'agents-done' } as const

/** Folded until opened: the finished groups. */
export const DEFAULT_VIEW: ViewState = { expanded: [], collapsed: [SECTION.jobsDone, SECTION.agentsDone] }

const color = (tone: Tone) => TONE_COLOR[tone]

/** Each section's own hue: its title chip, rule and detail gutter, and nothing a state is drawn in. */
const HUE = { jobs: 'planMode', agents: 'merged' } as const

const isRunningAgent = (row: AgentRow, roster: ReadonlyMap<string, AgentInfo>) =>
  !isFinishedAgentStatus(roster.get(row.id)?.status)

const agentName = (row: AgentRow, roster: ReadonlyMap<string, AgentInfo>) => {
  const one = roster.get(row.id)
  return [one?.type ?? row.type ?? row.id, one?.description ?? row.description ?? ''].filter(Boolean).join('  ')
}

const outOf = (row: AgentRow, roster: ReadonlyMap<string, AgentInfo>) => {
  const usage = roster.get(row.id)?.usage
  return usage ? usage.reduce((n, u) => n + u.output_tokens, 0) : (row.outTokens ?? 0)
}

const subagents = (s: Snapshot) => s.agents.filter(row => row.id !== 'main')

// ---------------------------------------------------------------- band

/**
 * One line: `bg ▶3 jobs ✗1 failed ▶2 agents │ ▶ e2e 41/262 · 9m [open]`, or,
 * with nothing running, a dim summary of the session; `undefined` (no row)
 * before anything ran.
 */
export function bandRow(kit: Kit, s: Snapshot, width: number, act: Actions) {
  const { Button, Text } = kit
  const running = s.jobs.filter(job => job.status === 'running').length
  const unknown = s.jobs.filter(job => job.status === 'unknown').length
  const failed = s.jobs.filter(job => job.status === 'failed' && s.now - (job.endedAt ?? 0) <= s.recentFailMs).length
  const agentsRunning = subagents(s).filter(row => isRunningAgent(row, s.roster)).length
  const tail = s.paneOpen ? '  [close]' : '  [open]'
  const brand = ' bg '
  const brandChip = (
    <Text bold inverse>
      {brand}
    </Text>
  )
  const tailText = (
    <Text bold color="suggestion">
      {tail}
    </Text>
  )

  if (running + agentsRunning === 0) {
    if (!hasHistory(s.totals) && unknown === 0) return undefined
    const parts = [...totalsParts(s.totals), ...(unknown > 0 ? [{ tone: 'unknown' as const, text: `?${unknown}` }] : [])]
    const lead = ' idle · jobs '
    const used = brand.length + lead.length + parts.reduce((n, p) => n + p.text.length + 1, 0) + tail.length
    const last = s.totals.lastAt === undefined ? '' : ` · last activity ${elapsed(s.now - s.totals.lastAt)} ago`
    return (
      <Button key="band" plain onPress={act.togglePane}>
        {brandChip}
        <Text dimColor>{lead}</Text>
        {parts.map(p => (
          <Text color={color(p.tone)}>{p.text} </Text>
        ))}
        <Text dimColor>{fit(`· ${s.totals.agents} agents done${last}`, width - used)}</Text>
        {tailText}
      </Button>
    )
  }

  const chips: { hue?: string; text: string }[] = [
    { hue: running > 0 ? HUE.jobs : undefined, text: ` ▶${running} jobs` },
    ...(failed > 0 ? [{ hue: color('bad'), text: `  ✗${failed} failed` }] : []),
    ...(unknown > 0 ? [{ hue: color('unknown'), text: `  ?${unknown}` }] : []),
    { hue: agentsRunning > 0 ? HUE.agents : undefined, text: `  ▶${agentsRunning} agents` },
  ]
  const used = brand.length + chips.reduce((n, c) => n + c.text.length, 0) + tail.length
  const job = focusJob(s.jobs)
  let focusName = ''
  let focusMeta = ''
  if (job) {
    const meta = [job.progress, job.failures > 0 ? `×${job.failures}` : '', elapsed(s.now - job.startedAt)]
      .filter(Boolean)
      .join(' ')
    const room = width - used
    focusName = fit(`  │ ▶ ${fit(nameOf(job), Math.max(4, room - meta.length - 9))}`, room)
    focusMeta = fit(` · ${meta}`, room - cells(focusName))
  }
  return (
    <Button key="band" plain onPress={act.togglePane}>
      {brandChip}
      {chips.map(c => (
        <Text bold={c.hue !== undefined} color={c.hue} dimColor={c.hue === undefined}>
          {c.text}
        </Text>
      ))}
      <Text>{focusName}</Text>
      <Text dimColor>{focusMeta}</Text>
      {tailText}
    </Button>
  )
}

// ---------------------------------------------------------------- pane

/** ` ────`: fills a section's header to its width, marking where it starts. */
const rule = (width: number) => (width < 2 ? '' : ` ${'─'.repeat(width - 1)}`)

/**
 * ` ▾ JOBS  ▶2 ✗1 ─────── tail`, `width` cells in all: a press folds the
 * section. A count with no tone is drawn dim; one with no room is left out.
 */
function sectionHeader(
  kit: Kit,
  section: { id: string; open: boolean; name: string; hue: string; counts: { tone?: Tone; text: string }[]; tail?: string },
  width: number,
  act: Actions,
) {
  const { Button, Text } = kit
  const { id, open, name, hue, counts, tail = '' } = section
  const title = ` ${open ? '▾' : '▸'} ${name} `
  let room = width - title.length
  const shown = counts.filter(c => {
    const isFitting = c.text.length + 1 <= room
    if (isFitting) room -= c.text.length + 1
    return isFitting
  })
  return (
    <Button key={`sec-${id}`} plain onPress={() => act.toggle(id)}>
      <Text bold color="inverseText" backgroundColor={hue}>{title}</Text>
      {shown.map(c => (
        <Text bold={c.tone !== undefined} color={c.tone && color(c.tone)} dimColor={c.tone === undefined}>
          {' '}
          {c.text}
        </Text>
      ))}
      <Text color={hue}>{rule(room - tail.length)}</Text>
      <Text dimColor>{fit(tail, room)}</Text>
    </Button>
  )
}

/** A row's parts, each in its own color: the state on its glyph, the name plain, the rest dim. */
function rowLine(kit: Kit, row: { open: boolean; tone: Tone; glyph: string; name: string; figures: Figure[] }, width: number) {
  const { Text } = kit
  const parts = rowParts(row.open ? '▾' : '▸', row.glyph, row.name, row.figures, width)
  return (
    <Text>
      <Text dimColor>{parts.arrow} </Text>
      <Text bold color={color(row.tone)}>{parts.glyph} </Text>
      <Text bold={row.tone === 'running'}>{parts.name}</Text>
      {parts.figures.map(figure => (
        <Text color={figure.tone && color(figure.tone)} dimColor={figure.tone === undefined}>
          {GAP}
          {figure.text}
        </Text>
      ))}
    </Text>
  )
}

const GUTTER = '  │ '
const LABEL_WIDTH = 6

/** `  │ cmd   npm test`: a detail under an open row, its gutter in the section's hue. */
function detailLine(kit: Kit, hue: string, label: string, value: string, width: number) {
  const { Text } = kit
  return (
    <Text>
      <Text color={hue}>{GUTTER}</Text>
      <Text dimColor>{label.padEnd(LABEL_WIDTH)}</Text>
      <Text>{fit(value, width - GUTTER.length - LABEL_WIDTH)}</Text>
    </Text>
  )
}

function jobDetail(kit: Kit, job: Job, s: Snapshot, width: number, act: Actions) {
  const { Box, Button, Text } = kit
  const line = (label: string, value: string) => detailLine(kit, HUE.jobs, label, value, width)
  const exit = job.exitCode === undefined ? '' : `   exit ${job.exitCode}`
  return (
    <Box flexDirection="column">
      {line('cmd', job.command)}
      {line('out', job.path || '(no output file found)')}
      {job.lastLine !== '' && line('last', job.lastLine)}
      {line('start', `${elapsed(s.now - job.startedAt)} ago${exit}`)}
      <Box flexDirection="row">
        <Text color={HUE.jobs}>{GUTTER}</Text>
        {isLive(job) && (
          <Button key={`stop-${job.id}`} plain onPress={() => act.stop(job.id)}>
            <Text bold color={color('bad')}>[stop]</Text>
          </Button>
        )}
        {isLive(job) && <Text>{'  '}</Text>}
        {job.path !== '' && (
          <Button key={`copy-${job.id}`} plain onPress={press => act.copy(job.path, press)}>
            <Text color="suggestion">[copy path]</Text>
          </Button>
        )}
      </Box>
    </Box>
  )
}

function jobRow(kit: Kit, job: Job, s: Snapshot, width: number, act: Actions) {
  const { Box, Button } = kit
  const open = s.view.expanded.includes(job.id)
  const row = {
    open,
    tone: toneOf(job.status),
    glyph: mark(job.status),
    name: nameOf(job),
    figures: jobFigures(job, s.now, s.staleMs),
  }
  return (
    <Box flexDirection="column">
      <Button key={job.id} plain onPress={() => act.toggle(job.id)}>
        {rowLine(kit, row, width)}
      </Button>
      {open && jobDetail(kit, job, s, width, act)}
    </Box>
  )
}

function agentRow(kit: Kit, row: AgentRow, s: Snapshot, width: number, act: Actions) {
  const { Box, Button, Text } = kit
  const key = `agent-${row.id}`
  const open = s.view.expanded.includes(key)
  const running = isRunningAgent(row, s.roster)
  const figures = [
    { text: `${shortModel(row.model)}@${shortEffort(row.effort)}` },
    { text: `${row.steps} st` },
    { text: elapsed((running ? s.now : row.lastAt) - row.firstAt) },
  ]
  const tone: Tone = running ? 'running' : 'stopped'
  const line = (label: string, value: string) => detailLine(kit, HUE.agents, label, value, width)
  const cost = s.roster.get(row.id)?.cost?.usd ?? row.costUsd
  const out = outOf(row, s.roster)
  return (
    <Box flexDirection="column">
      <Button key={key} plain onPress={() => act.toggle(key)}>
        {rowLine(kit, { open, tone, glyph: running ? '▶' : '·', name: agentName(row, s.roster), figures }, width)}
      </Button>
      {open && (
        <Box flexDirection="column">
          {line('model', `${shortModel(row.model)}@${row.effort}  ${row.steps} steps`)}
          {line('id', row.id)}
          {(out > 0 || cost !== undefined) &&
            line('usage', [out > 0 ? `${tokens(out)} out` : '', cost === undefined ? '' : `$${cost.toFixed(2)}`].filter(Boolean).join('   '))}
          {line('state', running ? `running ${elapsed(s.now - row.firstAt)}` : `finished ${elapsed(s.now - row.lastAt)} ago`)}
          <Box flexDirection="row">
            <Text color={HUE.agents}>{GUTTER}</Text>
            <Button key={`view-${row.id}`} plain onPress={() => act.viewAgent(row.id)}>
              <Text color="suggestion">[view transcript]</Text>
            </Button>
          </Box>
        </Box>
      )}
    </Box>
  )
}

/** `  ▸ done 7  ✓5 ✗1 ■1`: a folded group of finished rows. */
function doneHeader(kit: Kit, id: string, open: boolean, count: number, parts: { tone: Tone; text: string }[], act: Actions) {
  const { Button, Text } = kit
  return (
    <Button key={`sec-${id}`} plain onPress={() => act.toggle(id)}>
      <Text dimColor>{`  ${open ? '▾' : '▸'} done ${count}  `}</Text>
      {parts.map(p => (
        <Text color={color(p.tone)}>
          {p.text}{' '}
        </Text>
      ))}
    </Button>
  )
}

function jobsSection(kit: Kit, s: Snapshot, width: number, act: Actions) {
  const { Box, Button, Text } = kit
  const open = !s.view.collapsed.includes(SECTION.jobs)
  const live = s.jobs.filter(isLive).sort((a, b) => b.startedAt - a.startedAt)
  const done = s.jobs.filter(isDone).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
  const counts = (['running', 'ok', 'bad', 'stopped', 'unknown'] as const)
    .map(tone => ({ tone, n: s.jobs.filter(job => toneOf(job.status) === tone).length }))
    .filter(c => c.n > 0)
    .map(c => ({ tone: c.tone, text: `${TONE_GLYPH[c.tone]}${c.n}` }))
  const buttons = ' [clear] [x]'
  const doneOpen = !s.view.collapsed.includes(SECTION.jobsDone)
  const header = { id: SECTION.jobs, open, name: 'JOBS', hue: HUE.jobs, counts }
  return (
    <Box flexDirection="column">
      <Box flexDirection="row">
        {sectionHeader(kit, header, width - buttons.length, act)}
        <Text> </Text>
        <Button key="clear" plain dimColor label="[clear]" onPress={act.clear} />
        <Text> </Text>
        <Button key="close" plain dimColor role="dismiss" label="[x]" onPress={act.close} />
      </Box>
      {open && live.length === 0 && <Text dimColor>  none running</Text>}
      {open && live.map(job => jobRow(kit, job, s, width, act))}
      {open &&
        done.length > 0 &&
        doneHeader(kit, SECTION.jobsDone, doneOpen, done.length, totalsParts(tallyOf(EMPTY_TALLY, done, 0)), act)}
      {open && doneOpen && done.map(job => jobRow(kit, job, s, width, act))}
    </Box>
  )
}

function agentsSection(kit: Kit, s: Snapshot, width: number, act: Actions) {
  const { Box, Button, Text } = kit
  const open = !s.view.collapsed.includes(SECTION.agents)
  const rows = subagents(s)
  const live = rows.filter(row => isRunningAgent(row, s.roster)).reverse()
  const done = rows.filter(row => !isRunningAgent(row, s.roster)).reverse()
  const main = s.agents.find(row => row.id === 'main')
  const mainText = main ? ` main ${shortModel(main.model)}@${shortEffort(main.effort)}` : ''
  const doneOpen = !s.view.collapsed.includes(SECTION.agentsDone)
  const counts = [{ tone: live.length > 0 ? ('running' as const) : undefined, text: `▶${live.length}` }]
  const header = { id: SECTION.agents, open, name: 'AGENTS', hue: HUE.agents, counts, tail: mainText }
  return (
    <Box flexDirection="column">
      {sectionHeader(kit, header, width, act)}
      {open && live.length === 0 && <Text dimColor>  none running</Text>}
      {open && live.map(row => agentRow(kit, row, s, width, act))}
      {open && done.length > 0 && doneHeader(kit, SECTION.agentsDone, doneOpen, done.length, [], act)}
      {open && doneOpen && done.map(row => agentRow(kit, row, s, width, act))}
    </Box>
  )
}

/** The idle header: the state first, the session's totals under it. */
function idleHeader(kit: Kit, s: Snapshot, width: number) {
  const { Box, Text } = kit
  const parts = totalsParts(s.totals)
  const last = s.totals.lastAt === undefined ? '' : ` · last ${elapsed(s.now - s.totals.lastAt)} ago`
  const used = 'session  jobs '.length + parts.reduce((n, p) => n + p.text.length + 1, 0)
  return (
    <Box flexDirection="column">
      <Text bold>{fit('Idle · nothing running', width)}</Text>
      <Box flexDirection="row">
        <Text dimColor>session  jobs </Text>
        {parts.map(p => (
          <Text color={color(p.tone)}>{p.text} </Text>
        ))}
        <Text dimColor>{fit(`· agents ${s.totals.agents}${last}`, width - used)}</Text>
      </Box>
      <Text> </Text>
    </Box>
  )
}

export function paneBody(kit: Kit, s: Snapshot, width: number, act: Actions) {
  const { Box, Button, Text } = kit
  const idle = !s.jobs.some(job => job.status === 'running') && !subagents(s).some(row => isRunningAgent(row, s.roster))
  const viewing = s.viewingAgent === undefined ? undefined : s.agents.find(row => row.id === s.viewingAgent)
  return (
    <Box flexDirection="column">
      {s.viewingAgent !== undefined && (
        <Button key="back" plain onPress={act.back}>
          <Text color={color('running')}>
            {fit(`← back to main   viewing ${viewing ? agentName(viewing, s.roster) : s.viewingAgent}`, width)}
          </Text>
        </Button>
      )}
      {idle && idleHeader(kit, s, width)}
      {jobsSection(kit, s, width, act)}
      <Text> </Text>
      {agentsSection(kit, s, width, act)}
    </Box>
  )
}
