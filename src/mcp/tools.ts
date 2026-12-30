import { z } from 'zod'
import type { DraftDoc, RequestDoc, Role } from '../data/schema.ts'
import type { FacilityStore } from '../data/store.ts'
import { buildProblem, planOf, rowsOf, type Rows } from '../domain/build.ts'
import { addMonths, dayOfWeek, daysOfMonth, monthLabel, thisMonth, WEEKDAYS } from '../domain/calendar.ts'
import { check, type Issue } from '../domain/check.ts'
import { findConflicts } from '../domain/conflicts.ts'
import { cellLabel, describeConflict, describeIssue, groupIssues, shortNames } from '../domain/label.ts'
import { REQUEST_LABEL, type RequestType } from '../domain/requests.ts'
import { hasOnCall, KIND_LABEL, KINDS, LEVEL_LABEL } from '../domain/setup.ts'
import type { Cell, Problem } from '../domain/types.ts'
import type { SolveResult } from '../solver/solve.ts'

/**
 * AI（MCPクライアント）から使える操作。PC版とクラウド版で共通。
 * 公開、削除、設定と権限の変更は、人が画面で確かめて行うものとし、ここには加えない。
 */
export interface ToolContext {
  store: FacilityStore
  role: Role
  /** シフトに入る本人のスタッフID。PC版では null */
  staffId: string | null
  facilityName: string
  solve(p: Problem): Promise<SolveResult>
}

/** all: 全員 / self: シフトに入る本人 / planner: 管理者とシフト作成者 */
type Audience = 'all' | 'self' | 'planner'
export interface Tool {
  name: string
  title: string
  description: string
  audience: Audience
  input: z.ZodObject
  readOnly: boolean
  /** 今ある内容を書き換えることがある */
  destructive?: boolean
  run(c: ToolContext, args: any): Promise<string>
}
const tool = <S extends z.ZodRawShape>(t: Omit<Tool, 'input' | 'run'> & { input: S; run(c: ToolContext, args: z.infer<z.ZodObject<S>>): Promise<string> }): Tool =>
  ({ ...t, input: z.strictObject(t.input) }) as Tool

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).describe('月。例: 2027-02')
const day = z.int().min(1).max(31).describe('日（1〜31）')
const REQUEST_TYPES = Object.keys(REQUEST_LABEL) as [RequestType, ...RequestType[]]
const requestChanges = z.array(z.strictObject({
  day, type: z.enum([...REQUEST_TYPES, 'none']).describe(`${Object.entries(REQUEST_LABEL).map(([k, l]) => `${k}: ${l}`).join('、')}、none: 希望を取り消す`),
})).min(1).max(31).describe('変える日だけを指定する。書かなかった日はそのまま残る')

const dateLabel = (d: Date) => d.toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
const checkDay = (m: string, d: number) => { if (d > daysOfMonth(m).length) throw new Error(`${monthLabel(m)}に${d}日はありません`) }
const requestText = (days: RequestDoc['days']) =>
  Object.entries(days).sort(([a], [b]) => Number(a) - Number(b)).map(([d, t]) => `${d}日 ${REQUEST_LABEL[t]}`).join('、') || 'なし'

function applyRequests(m: string, now: RequestDoc['days'], changes: { day: number; type: RequestType | 'none' }[]) {
  const days = { ...now }
  for (const c of changes) {
    checkDay(m, c.day)
    if (c.type === 'none') delete days[c.day]
    else days[c.day] = c.type
  }
  return days
}
async function saveRequests({ store }: ToolContext, m: string, staffId: string, changes: { day: number; type: RequestType | 'none' }[]) {
  const id = `${m}_${staffId}`
  let days: RequestDoc['days'] = {}
  await store.modify('requests', id, (now) => {
    days = applyRequests(m, now?.days ?? {}, changes)
    return { month: m, staffId, days }
  })
  return days
}

type Named = { id: string; name: string }
/** 1人1行の表。AIが人を取り違えないよう、IDも付ける */
function table(m: string, staff: Named[], sections: Named[], rows: Rows, marks?: (id: string, day: number) => string): string {
  const short = shortNames(sections), days = daysOfMonth(m)
  return [
    `凡例: ${sections.map((k) => `${short[k.id]}=${k.name}`).join(' ')} 当=当直 明=当直明け 休=休み *=オンコール（休*心 は、休みで心カテの待機）`,
    ['スタッフID', '氏名', ...days.map((d, i) => `${i + 1}${WEEKDAYS[dayOfWeek(d.date)]}${d.kind === 'holiday' ? '祝' : ''}`)].join(','),
    ...staff.map((s) => [s.id, s.name, ...days.map((_, i) => (rows[s.id]?.[i] ? cellLabel(rows[s.id]![i]!, short) : '') + (marks?.(s.id, i) ?? ''))].join(',')),
  ].join('\n')
}

/** 作成中のシフトと、自動作成・検算に渡す問題 */
async function loadMonth(store: FacilityStore, m: string) {
  const before = addMonths(m, -1)
  const [staff, skills, affinities, requests, nextRequests, settings, period, draft, published, prevPublished, prevDraft] = await Promise.all([
    store.list('staff'), store.list('skills'), store.list('affinities'), store.list('requests', { month: m }), store.list('requests', { month: addMonths(m, 1) }), store.get('settings', 'main'),
    store.get('periods', m), store.get('drafts', m), store.get('schedules', m), store.get('schedules', before), store.get('drafts', before),
  ])
  if (!settings || settings.setupStep !== null) throw new Error('初期設定が終わっていません。アプリの画面で初期設定をしてください')
  const problem = buildProblem({
    month: m, staff, skills, settings, affinities, period, requests, nextRequests, previous: prevPublished?.rows ?? prevDraft?.rows ?? null,
    rows: draft?.rows ?? {}, locks: draft?.locks ?? {}, keepInactive: m <= thisMonth(),
  })
  return { problem, draft, published }
}
const MAX_ISSUES = 60
function issueText(p: Problem, issues: Issue[]): string {
  if (issues.length === 0) return '確認が必要な点: なし'
  const sorted = groupIssues(issues).sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error') || (a.day ?? -1) - (b.day ?? -1))
  const lines = sorted.slice(0, MAX_ISSUES).map((i) => `- ${i.severity === 'error' ? '【違反】' : ''}${i.day !== null ? `${i.day + 1}日${i.code === 'section-switch' ? 'の週' : ''} ` : ''}${describeIssue(i, p)}`)
  return [`確認が必要な点（${sorted.length}件。【違反】は必ず守る条件を満たしていないもの）:`, ...lines,
    ...(sorted.length > MAX_ISSUES ? [`- ほか${sorted.length - MAX_ISSUES}件`] : [])].join('\n')
}
const PUBLISH_NOTE = 'これは下書きで、公開は人がアプリの「シフト作成」の画面で行います。'

export const TOOLS: Tool[] = [
  tool({
    name: 'get_overview', title: '概要', audience: 'all', readOnly: true, input: {},
    description: '今日の日付、自分の権限、希望を募集している月、シフトが公開されている月を調べる。最初に呼ぶとよい。',
    async run({ store, role, staffId, facilityName }) {
      const months = [0, 1, 2].map((n) => addMonths(thisMonth(), n))
      const [periods, me, ...schedules] = await Promise.all([
        store.list('periods'), staffId ? store.get('staff', staffId) : null, ...months.map((m) => store.get('schedules', m))])
      const open = periods.filter((p) => p.deadline && p.deadline > new Date())
      return [
        `今日: ${dateLabel(new Date())}`,
        ...(facilityName ? [`病院: ${facilityName}`] : []),
        `権限: ${{ admin: '施設管理者', scheduler: 'シフト作成者', staff: 'スタッフ' }[role]}`,
        ...(me ? [`本人: ${me.name}`] : []),
        `希望を募集中の月: ${open.map((p) => `${p.id}（締切 ${dateLabel(p.deadline!)}）`).join('、') || 'なし'}`,
        `公開済みの月（今月から3か月）: ${months.filter((_, i) => schedules[i]).join('、') || 'なし'}`,
      ].join('\n')
    },
  }),
  tool({
    name: 'get_schedule', title: '公開シフトを見る', audience: 'all', readOnly: true,
    input: { month, whose: z.enum(['me', 'all']).default('all').describe('me: 自分の予定だけ、all: 全員') },
    description: '公開されたシフトと、公開後に変わった予定を見る。作成中の下書きは含まない。',
    async run({ store, staffId }, { month: m, whose }) {
      const s = await store.get('schedules', m)
      if (!s) return `${monthLabel(m)}のシフトは、まだ公開されていません`
      const staff = whose === 'me' ? s.staff.filter((x) => x.id === staffId) : s.staff
      if (staff.length === 0) return `${monthLabel(m)}のシフトに、あなたの予定はありません`
      const changes = (s.changes ?? []).flatMap((l) => staff.filter((x) => l.staff[x.id]).map((x) =>
        `- 第${l.version}版（${dateLabel(l.at)}） ${x.name}: ${l.staff[x.id]!.map((d) => `${d.day}日 ${d.before}→${d.after}`).join('、')}`))
      return [`${monthLabel(m)}の公開シフト${s.version ? `（第${s.version}版）` : ''}`, table(m, staff, s.sections, s.rows),
        ...(changes.length ? ['公開後の変更:', ...changes.slice(0, MAX_ISSUES)] : [])].join('\n')
    },
  }),
  tool({
    name: 'get_my_requests', title: '自分の希望を見る', audience: 'self', readOnly: true, input: { month },
    description: '自分が出した、休みや当直・オンコール免除などの希望と、締切を見る。',
    async run({ store, staffId }, { month: m }) {
      const [period, mine] = await Promise.all([store.get('periods', m), store.get('requests', `${m}_${staffId}`)])
      const deadline = period?.deadline
      return `${monthLabel(m)}: ${!deadline ? 'まだ募集していません' : deadline > new Date() ? `募集中（締切 ${dateLabel(deadline)}）` : '締め切りました'}\n自分の希望: ${mine ? requestText(mine.days) : '未提出'}`
    },
  }),
  tool({
    name: 'set_my_requests', title: '自分の希望を出す', audience: 'self', readOnly: false, destructive: true, input: { month, changes: requestChanges },
    description: '自分の希望を出す、または変える。すぐに提出される。募集中の月だけ使える。理由は不要で、書く欄もない。休み希望（offとoffWish）の前日には、当直とオンコールは入らない。',
    async run(c, { month: m, changes }) {
      const period = await c.store.get('periods', m)
      if (!period?.deadline) throw new Error(`${monthLabel(m)}の希望は、まだ募集していません`)
      if (period.deadline <= new Date()) throw new Error(`${monthLabel(m)}の希望は締め切りました。変更は管理者に相談してください`)
      return `提出しました。${monthLabel(m)}の自分の希望: ${requestText(await saveRequests(c, m, c.staffId!, changes))}`
    },
  }),
  tool({
    name: 'list_staff', title: 'スタッフと設定を見る', audience: 'planner', readOnly: true, input: {},
    description: '部門（IDと必要人数）、当直などの規則、スタッフ（ID、部門ごとの習熟度、当直とオンコールの可否）を見る。ほかの操作に使うIDを調べられる。',
    async run({ store }) {
      const [settings, staff, skills] = await Promise.all([store.get('settings', 'main'), store.list('staff'), store.list('skills')])
      if (!settings) throw new Error('初期設定が終わっていません。アプリの画面で初期設定をしてください')
      const of = new Map(skills.map((k) => [k.id, k]))
      return [
        '部門（ID、名前、必要人数）:',
        ...settings.sections.map((k) => `- ${k.id}、${k.name}、${KINDS.map((d) => `${KIND_LABEL[d]}${k.demand[d].need}名`).join(' ')}${k.onCall && KINDS.some((d) => k.onCall!.need[d] > 0) ? `、オンコール ${KINDS.map((d) => `${KIND_LABEL[d]}${k.onCall!.need[d]}名`).join(' ')}` : ''}`),
        `当直: 毎日${settings.night.need}名、最短で${settings.night.minGap}日後。連勤は${settings.maxConsecutive}日まで${hasOnCall(settings) ? '' : '。オンコールなし'}`,
        'スタッフ（ID、氏名、習熟度、当直、オンコール）:',
        ...staff.filter((s) => s.active).sort((a, b) => a.order - b.order).map((s) => {
          const k = of.get(s.id)
          return `- ${s.id}、${s.name}、${settings.sections.filter((x) => k?.levels[x.id]).map((x) => `${x.name}:${LEVEL_LABEL[k!.levels[x.id]!]}`).join(' ') || '担当なし'}、当直${k?.canNight ? '可' : '不可'}、オンコール${k?.canOnCall ? '可' : '不可'}`
        }),
      ].join('\n')
    },
  }),
  tool({
    name: 'get_requests', title: '全員の希望を見る', audience: 'planner', readOnly: true, input: { month },
    description: '全員の希望と、まだ出していない人を見る。',
    async run({ store }, { month: m }) {
      const [staff, requests, period] = await Promise.all([store.list('staff'), store.list('requests', { month: m }), store.get('periods', m)])
      const of = new Map(requests.map((r) => [r.staffId, r.days]))
      return [
        `${monthLabel(m)}の希望${period?.deadline ? `（締切 ${dateLabel(period.deadline)}）` : ''}`,
        ...staff.filter((s) => s.active).sort((a, b) => a.order - b.order).map((s) => `- ${s.id}、${s.name}: ${of.has(s.id) ? requestText(of.get(s.id)!) : '未提出'}`),
      ].join('\n')
    },
  }),
  tool({
    name: 'set_requests', title: 'スタッフの希望を代わりに入れる', audience: 'planner', readOnly: false, destructive: true,
    input: { month, staffId: z.string().describe('list_staff で調べたスタッフID'), changes: requestChanges },
    description: 'スタッフの希望を、管理者が代わりに入れる、または変える。締切後も使える。',
    async run(c, { month: m, staffId, changes }) {
      const s = /^[A-Za-z0-9_-]+$/.test(staffId) ? await c.store.get('staff', staffId) : null
      if (!s) throw new Error('このIDのスタッフはいません。list_staff で確かめてください')
      return `保存しました。${s.name}さんの${monthLabel(m)}の希望: ${requestText(await saveRequests(c, m, staffId, changes))}`
    },
  }),
  tool({
    name: 'get_draft', title: '作成中のシフトを見る', audience: 'planner', readOnly: true, input: { month },
    description: '作成中のシフトの下書きと、人員不足や条件の違反などの確認が必要な点を見る。',
    async run({ store }, { month: m }) {
      const { problem: p, draft, published } = await loadMonth(store, m)
      if (!draft) return `${monthLabel(m)}の下書きはありません。create_draft で作れます`
      const plan = planOf(p, draft.rows)
      return [`${monthLabel(m)}の下書き（${published ? '公開したものがあります' : '未公開'}。末尾の # は固定した予定）`,
        table(m, p.staff, p.sections, rowsOf(p, plan), (id, d) => (draft.locks[id]?.includes(d) ? '#' : '')), issueText(p, check(p, plan))].join('\n')
    },
  }),
  tool({
    name: 'create_draft', title: 'シフトを自動作成する', audience: 'planner', readOnly: false, destructive: true, input: { month },
    description: '習熟度、希望、当直、オンコールなどの条件から、1か月のシフトの下書きを自動で作る。今の下書きは、固定した予定を除いて置き換わる。1分ほどかかることがある。公開はしない。',
    async run({ store, solve }, { month: m }) {
      if (m < thisMonth()) throw new Error('終わった月のシフトは作れません')
      const { problem: p, draft } = await loadMonth(store, m)
      if (p.staff.length === 0) throw new Error('スタッフが登録されていません')
      const conflicts = findConflicts(p)
      if (conflicts.length) throw new Error(`次の点が矛盾しているため、作成できません。\n${conflicts.map((c) => `- ${describeConflict(c, p)}`).join('\n')}`)
      const r = await solve(p)
      if (r.status === 'infeasible') throw new Error('必ず守る条件どうしが矛盾しているため、作成できません。固定した予定と「休み必須」を見直してください')
      if (!r.plan) throw new Error('時間内に案を作れませんでした。アプリの画面から作成してください')
      // 計算している間に人が直していたら、その変更を消さない
      const rows = rowsOf(p, r.plan)
      await store.modify('drafts', m, (now) => {
        if (now?.updatedAt.getTime() !== draft?.updatedAt.getTime()) throw new Error('作成している間に、ほかの人が下書きを直したため、保存しませんでした。get_draft で確かめてから、もう一度作成してください')
        return { rows, locks: draft?.locks ?? {}, updatedAt: new Date() }
      })
      return [`${monthLabel(m)}の下書きを作りました。${r.status === 'optimal' ? '' : '時間内に見つかった最も良い案で、アプリの画面で作り直すと改善することがあります。'}${PUBLISH_NOTE}`,
        table(m, p.staff, p.sections, rowsOf(p, r.plan)), issueText(p, check(p, r.plan))].join('\n')
    },
  }),
  tool({
    name: 'edit_draft', title: '作成中のシフトを直す', audience: 'planner', readOnly: false, destructive: true,
    input: { month, changes: z.array(z.strictObject({
      staffId: z.string(), day,
      sectionId: z.string().nullable().describe('日中の部門のID。勤務しないなら null'),
      night: z.boolean().default(false).describe('当直に入るか。翌日は自動で明けになる'),
      onCall: z.string().nullable().default(null).describe('オンコールを担当する部門のID。なければ null'),
      lock: z.boolean().default(true).describe('固定するか。固定すると、作り直しても変わらない'),
    })).min(1).max(200) },
    description: '作成中のシフトの予定を、1人1日ごとに置き換える。2人を入れ替えるときは、2件とも指定する。直したあとの確認が必要な点を返す。公開はしない。',
    async run({ store }, { month: m, changes }) {
      const { problem: p, draft } = await loadMonth(store, m)
      if (!draft) throw new Error(`${monthLabel(m)}の下書きがありません。先に create_draft で作ってください`)
      let rows: Rows = {}
      const section = (id: string) => { if (!p.sections.some((k) => k.id === id)) throw new Error(`部門「${id}」はありません。list_staff でIDを確かめてください`) }
      const apply = (now: DraftDoc): DraftDoc => {
        rows = rowsOf(p, planOf(p, now.rows))
        const locks = Object.fromEntries(Object.entries(now.locks).map(([k, v]) => [k, new Set(v)]))
        // 当直の翌日の明けは前日で決まるため、日の順に当てはめる
        for (const c of [...changes].sort((a, b) => a.day - b.day)) {
          checkDay(m, c.day)
          const s = p.staff.find((x) => x.id === c.staffId)
          if (!s) throw new Error(`スタッフ「${c.staffId}」はいません。list_staff でIDを確かめてください`)
          const d = c.day - 1, who = `${s.name}さんの${c.day}日`
          if (c.sectionId !== null) section(c.sectionId)
          if (c.onCall !== null) section(c.onCall)
          const needsDay = p.night.includesDay && p.days[d]!.kind === 'weekday'
          if (c.night && needsDay && c.sectionId === null) throw new Error(`${who}: 平日の当直には、日中の部門も指定してください`)
          if (c.night && !needsDay && c.sectionId !== null) throw new Error(`${who}: この日の当直では、日中は勤務しません。sectionId を null にしてください`)
          if (c.night && c.onCall !== null) throw new Error(`${who}: 当直とオンコールは同時に指定できません`)
          const cell: Cell = { sectionId: c.sectionId, night: c.night, after: false, onCall: c.onCall }
          const next = [...rows[s.id]!]
          next[d] = cell
          const i = p.staff.indexOf(s)
          rows[s.id] = planOf(p, { ...rows, [s.id]: next })[i]!
          if (rows[s.id]![d]!.after) throw new Error(`${who}: 前日の当直明けです。先に前日の当直を外してください`)
          const set = (locks[s.id] ??= new Set())
          if (c.lock) set.add(d)
          else set.delete(d)
        }
        return { rows, locks: Object.fromEntries(Object.entries(locks).map(([k, v]) => [k, [...v]])), updatedAt: new Date() }
      }
      await store.modify('drafts', m, (now) => apply(now ?? draft))
      const plan = planOf(p, rows)
      const touched = [...new Set(changes.map((c) => c.staffId))]
      return [`${changes.length}件を直しました。${PUBLISH_NOTE}`, '直した人の予定:',
        table(m, p.staff.filter((s) => touched.includes(s.id)), p.sections, rows), issueText(p, check(p, plan))].join('\n')
    },
  }),
]

export const toolsFor = ({ role, staffId }: Pick<ToolContext, 'role' | 'staffId'>): Tool[] => TOOLS.filter((t) =>
  t.audience === 'all' || (t.audience === 'self' ? staffId !== null : role !== 'staff'))

/** 権限と引数を確かめてから実行する */
export async function callTool(c: ToolContext, name: string, args: unknown): Promise<string> {
  const t = toolsFor(c).find((x) => x.name === name)
  if (!t) throw new Error('この操作は使えません')
  const parsed = t.input.safeParse(args ?? {})
  if (!parsed.success) throw new Error(`指定が正しくありません: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('、')}`)
  return t.run(c, parsed.data)
}
