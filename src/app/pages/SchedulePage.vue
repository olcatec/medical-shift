<script setup lang="ts">
import { Check, ChevronLeft, ChevronRight, Download, Ellipsis, FileText, History, LockOpen, MessageSquareText, Printer, RefreshCw, Send, TriangleAlert, Undo2, WandSparkles } from '@lucide/vue'
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { DraftDoc, VersionDoc } from '../../data/schema.ts'
import { buildProblem, planOf, rowsOf, type Rows } from '../../domain/build.ts'
import { addMonths, monthLabel, thisMonth } from '../../domain/calendar.ts'
import { check, onCallNeed, type Issue } from '../../domain/check.ts'
import { findConflicts } from '../../domain/conflicts.ts'
import { swapped, withCell } from '../../domain/edit.ts'
import { describeConflict, groupIssues, issueKinds, issueText } from '../../domain/label.ts'
import type { Cell, Plan } from '../../domain/types.ts'
import { diffShifts, lastPublished, publishWrites, snapshotOf } from '../../domain/versions.ts'
import { useAutoSchedule } from '../autoSchedule.ts'
import AppDialog from '../components/AppDialog.vue'
import CellDialog from '../components/CellDialog.vue'
import CopyText from '../components/CopyText.vue'
import HelpTip from '../components/HelpTip.vue'
import PopMenu from '../components/PopMenu.vue'
import PublishDialog from '../components/PublishDialog.vue'
import ScheduleTable from '../components/ScheduleTable.vue'
import VersionList from '../components/VersionList.vue'
import { hasNotify, session, tellStaff } from '../session.ts'
import { useData } from '../useData.ts'
import { useExport } from '../useExport.ts'
import { useTask } from '../useTask.ts'

const props = defineProps<{ month?: string }>()
const router = useRouter()
const month = computed(() => /^\d{4}-(0[1-9]|1[0-2])$/.test(props.month ?? '') ? props.month! : addMonths(thisMonth(), 1))
const before = computed(() => addMonths(month.value, -1))
const go = (n: number) => router.push(`/schedule/${addMonths(month.value, n)}`)

const { store, collection, document: watchDocument, loadError } = useData()
const { busy, error, run } = useTask()
const auto = useAutoSchedule()
const staff = collection('staff')
const skills = collection('skills')
const affinities = collection('affinities')
const requests = collection('requests', () => ({ month: month.value }))
const nextRequests = collection('requests', () => ({ month: addMonths(month.value, 1) }))
const settings = watchDocument('settings', 'main')
const period = watchDocument('periods', month)
const draft = watchDocument('drafts', month)
const published = watchDocument('schedules', month)
const versions = collection('versions', () => ({ month: month.value }))
const beforePublished = watchDocument('schedules', before)
const beforeDraft = watchDocument('drafts', before)

const loading = computed(() => [staff, skills, affinities, requests, nextRequests, settings, period, draft, published, versions, beforePublished, beforeDraft]
  .some((x) => x.value === undefined))
const previous = computed(() => beforePublished.value?.rows ?? beforeDraft.value?.rows ?? null)
const problem = computed(() => loading.value || !settings.value ? null : buildProblem({
  month: month.value, staff: staff.value!, skills: skills.value!, settings: settings.value, affinities: affinities.value!,
  period: period.value!, requests: requests.value!, nextRequests: nextRequests.value!, previous: previous.value, rows: draft.value?.rows ?? {}, locks: draft.value?.locks ?? {},
  keepInactive: month.value <= thisMonth(),
}))
const plan = computed(() => (problem.value && draft.value ? planOf(problem.value, draft.value.rows) : null))
const rows = computed(() => (plan.value ? rowsOf(problem.value!, plan.value) : {}))
const requestDays = computed(() => Object.fromEntries((requests.value ?? []).map((r) => [r.staffId, r.days])))

// 警告
const ORDER: Issue['code'][] = ['night-short', 'section-short', 'night-skill-short', 'oncall-short', 'off-cut-over', 'affinity-strong', 'off-count']
const rank = (i: Issue) => (i.severity === 'error' ? -1 : ORDER.includes(i.code) ? ORDER.indexOf(i.code) : ORDER.length)
const issues = computed(() => groupIssues(plan.value ? check(problem.value!, plan.value) : [])
  .sort((a, b) => rank(a) - rank(b) || (a.day ?? -1) - (b.day ?? -1)))
const errors = computed(() => issues.value.filter((i) => i.severity === 'error').length)
const kinds = computed(() => (problem.value ? issueKinds(issues.value, problem.value) : []))
/** 内訳を開いている種類と、その中で選んだ1件。どちらも表で強調する */
const opened = ref<string | null>(null)
const picked = shallowRef<Issue | null>(null)
const kind = computed(() => kinds.value.find((k) => k.label === opened.value))
const focus = computed(() => (picked.value ? [picked.value] : kind.value?.issues ?? []))
const table = useTemplateRef('table')
async function look(label: string | null, issue: Issue | null = null) {
  opened.value = label
  picked.value = issue
  await nextTick()
  if (focus.value[0]) table.value?.reveal(focus.value[0])
}
const notice = ref('')
const conflicts = ref<string[]>([])
const editing = ref<{ staffId: string; day: number } | null>(null)
watch(month, () => { editing.value = null; publishing.value = false; panel.value = null; void look(null); notice.value = ''; conflicts.value = []; auto.cancel() })

const saveDraft = (rows: Rows, locks: DraftDoc['locks']) =>
  store.commit([{ type: 'set', collection: 'drafts', id: month.value, data: { rows, locks, updatedAt: new Date() } }])

// 作成が終わると表が置き換わるため、その間の手直しは受け付けない
const creating = ref(false)
const create = () => run(async () => {
  creating.value = true
  try { await createDraft() } finally { creating.value = false }
})
async function createDraft() {
  const p = problem.value!, target = month.value
  notice.value = ''
  void look(null)
  conflicts.value = findConflicts(p).map((c) => describeConflict(c, p))
  if (conflicts.value.length) return
  if (p.staff.length === 0) throw new Error('スタッフを登録してください')
  const locks = draft.value?.locks ?? {}, started = draft.value?.updatedAt.getTime()
  const result = await auto.run(p)
  if (!result || target !== month.value) return
  if (result.status === 'infeasible') throw new Error('必ず守る条件どうしが矛盾しているため、作成できません。固定した予定と「休み必須」を見直してください')
  if (!result.plan) throw new Error('時間内に案を作れませんでした。固定した予定を減らして、もう一度お試しください')
  // 計算している間に、AIやほかの人が直していたら、その変更を消さない
  if (draft.value?.updatedAt.getTime() !== started) throw new Error('作成している間に下書きが変更されたため、結果を保存しませんでした。もう一度作成してください')
  await saveDraft(rowsOf(p, result.plan), locks)
  const broken = check(p, result.plan).filter((i) => i.severity === 'error').length
  notice.value = broken ? `作成しましたが、必ず守る条件の違反が${broken}件あります`
    : result.status === 'optimal' ? '作成しました' : '作成しました。作り直すと、さらに良くなることがあります'
}

// 手直し
const editingStaff = computed(() => problem.value?.staff.find((s) => s.id === editing.value?.staffId))
const isLocked = (id: string, day: number) => draft.value?.locks[id]?.includes(day) ?? false
function applyEdit(cell: Cell, locked: boolean) {
  const { staffId, day } = editing.value!
  editing.value = null
  savePlan(withCell(problem.value!, plan.value!, staffId, day, cell), [staffId], day, locked)
}
function applySwap(other: string) {
  const { staffId, day } = editing.value!
  editing.value = null
  savePlan(swapped(problem.value!, plan.value!, staffId, other, day), [staffId, other], day, true)
}
function savePlan(next: Plan, staffIds: string[], day: number, locked: boolean) {
  notice.value = ''
  picked.value = null
  const locks = { ...draft.value!.locks }
  for (const id of staffIds) {
    const others = (locks[id] ?? []).filter((d) => d !== day)
    locks[id] = locked ? [...others, day] : others
  }
  void run(() => saveDraft(rowsOf(problem.value!, next), locks))
}
const lockCount = computed(() => problem.value?.locks.filter((l) => isLocked(l.staffId, l.day)).length ?? 0)
const unlockAll = () => { if (confirm('固定をすべて外しますか？ 予定はそのまま残ります。')) void run(() => saveDraft(rows.value, {})) }

// 「⋯」から開く枠
const panel = ref<'versions' | 'message' | null>(null)
const { busy: exporting, error: exportError, csv, print, pdf } = useExport(() => ({
  month: month.value, days: problem.value!.days, staff: problem.value!.staff, sections: problem.value!.sections, rows: rows.value }))

// 公開
const snapshot = computed(() => snapshotOf(rows.value, problem.value?.staff ?? [], problem.value?.sections ?? []))
const canonical = (v: unknown): string => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)
const changed = computed(() => {
  if (!published.value || !plan.value) return false
  const { rows, staff, sections } = published.value
  return canonical({ rows, staff, sections }) !== canonical(snapshot.value)
})
const publishing = ref(false)
const release = (note: string) => publishWrites({
  month: month.value, snapshot: snapshot.value, published: published.value!, versions: versions.value!, note, now: new Date(),
  by: session.memberships?.find((m) => m.facilityId === session.current?.facilityId)?.name || session.user?.email || '',
})
const nextVersion = computed(() => (publishing.value ? release('').version : 1))
/** 前に公開した版から予定が変わる人 */
const changedNames = computed(() => {
  const last = publishing.value ? lastPublished(published.value!, versions.value!) : null
  if (!last) return null
  const ids = diffShifts(last, snapshot.value)
  return [...snapshot.value.staff, ...last.staff.filter((s) => !snapshot.value.staff.some((x) => x.id === s.id))].filter((s) => ids[s.id]).map((s) => s.name)
})
const publish = (note: string, notify: boolean) => run(async () => {
  const { version, writes } = release(note), target = month.value
  await store.commit(writes)
  publishing.value = false
  notice.value = ''
  if (notify) await tellStaff('published', target, version)
})
/** 施設で使っている連絡手段に貼り付ける案内。PC版にはスタッフが開く画面がないので出さない */
const message = computed(() => {
  const p = published.value
  if (!p || session.mode === 'local') return ''
  const log = p.changes?.[0], latest = log && log.version === p.version ? log : undefined
  const who = p.staff.filter((s) => latest?.staff[s.id]).map((s) => s.name)
  const note = latest?.note ?? versions.value?.find((v) => v.version === p.version)?.note
  return [`${monthLabel(month.value)}のシフトを${latest ? '変更' : '公開'}しました${p.version ? `（第${p.version}版）` : ''}。`, note,
    who.length ? `予定が変わった方: ${who.length > 10 ? `${who.length}名` : who.join('、')}` : '', `${location.origin}/shifts/${month.value}`].filter(Boolean).join('\n')
})
function restore(v: VersionDoc) {
  if (!confirm(`今の下書きを、第${v.version}版の内容に置き換えますか？ 公開中のシフトは変わりません。`)) return
  void run(() => saveDraft(rowsOf(problem.value!, planOf(problem.value!, v.rows)), draft.value?.locks ?? {}))
}
function unpublish() {
  if (confirm('公開を取り消しますか？ スタッフから見えなくなります。作成中のシフトと、これまでの版は残ります。')) void run(() => store.commit([{ type: 'delete', collection: 'schedules', id: month.value }]))
}

// 日ごとの人数
const footer = computed(() => {
  if (!problem.value || !plan.value) return []
  const p = problem.value, all = plan.value
  const line = (name: string, cells: (d: number) => [number, number]) => ({ name, cells: p.days.map((_, d) => cells(d)) })
  const onNight = (d: number) => p.staff.filter((_, i) => all[i]![d]!.night)
  return [
    ...p.sections.map((k) => line(k.name, (d) => [
      p.staff.filter((s, i) => all[i]![d]!.sectionId === k.id && (s.skills[k.id] ?? 0) >= 2).length, k.demand[p.days[d]!.kind].need])),
    ...(p.night.need > 0 ? [line('当直', (d) => [onNight(d).length, p.night.need])] : []),
    ...p.sections.filter((k) => k.onCall && Object.values(k.onCall.need).some((n) => n > 0)).map((k) => line(`${k.name}オンコール`, (d) => [
      all.filter((r) => r[d]!.onCall === k.id).length, onCallNeed(p, k, d, onNight(d))])),
  ]
})
</script>

<template>
  <div class="mb-3 flex flex-wrap items-center gap-2 print:hidden">
    <button class="btn px-2" aria-label="前の月" @click="go(-1)"><ChevronLeft class="size-4.5" /></button>
    <h1 class="text-xl font-bold"><span class="sr-only">シフト作成 </span>{{ monthLabel(month) }}</h1>
    <button class="btn px-2" aria-label="次の月" @click="go(1)"><ChevronRight class="size-4.5" /></button>
    <template v-if="!loading && problem">
      <span v-if="published" class="badge badge-ok">{{ published.version ? `第${published.version}版 ` : '' }}公開中</span>
      <span v-else-if="draft" class="badge">未公開</span>
      <span v-if="published && changed" class="badge badge-warn">未公開の変更あり</span>
      <div class="ml-auto flex flex-wrap items-center gap-2" role="group" aria-label="操作">
        <template v-if="auto.seconds.value !== null">
          <span class="text-sm" role="status">作成中… {{ auto.seconds.value }}秒<span class="text-slate-600">（30名で約30秒）</span></span>
          <button class="btn" @click="auto.cancel()">中止</button>
        </template>
        <template v-else-if="draft">
          <button class="btn" :disabled="busy" @click="create"><RefreshCw class="size-4" />作り直す</button>
          <button class="btn-primary" :disabled="busy || (!!published && !changed)" @click="publishing = true"><Send class="size-4" />{{ published ? '変更を公開' : '公開する' }}</button>
        </template>
        <PopMenu v-if="auto.seconds.value === null && (draft || published || versions!.length)" label="ほかの操作" button-class="btn px-2" panel-class="right-0 top-full mt-1 w-60 p-2">
          <template #button><Ellipsis class="size-4.5" /></template>
          <button v-if="message && !changed" type="button" class="menu-item" @click="panel = 'message'"><MessageSquareText class="size-4.5" />スタッフへの案内文</button>
          <button v-if="versions!.length" type="button" class="menu-item" @click="panel = 'versions'"><History class="size-4.5" />公開した版（{{ versions!.length }}）</button>
          <button v-if="lockCount" type="button" class="menu-item" :disabled="busy" @click="unlockAll"><LockOpen class="size-4.5" />固定をすべて外す（{{ lockCount }}件）</button>
          <template v-if="plan">
            <button type="button" class="menu-item" @click="csv"><Download class="size-4.5" />CSV</button>
            <button type="button" class="menu-item" @click="print"><Printer class="size-4.5" />印刷</button>
            <button v-if="pdf" type="button" class="menu-item" :disabled="exporting" @click="pdf"><FileText class="size-4.5" />PDF</button>
          </template>
          <button v-if="published" type="button" class="menu-item text-red-700" :disabled="busy" @click="unpublish"><Undo2 class="size-4.5" />公開を取り消す</button>
        </PopMenu>
      </div>
    </template>
  </div>
  <p v-if="loadError || error || exportError" class="error mb-2" role="alert">{{ loadError || error || exportError }}</p>
  <p v-if="loading" class="note">読み込み中…</p>
  <p v-else-if="!problem">先に<RouterLink to="/setup" class="text-teal-800 underline">初期設定</RouterLink>をしてください。</p>
  <template v-else>
    <p v-if="notice" class="mb-3 text-sm print:hidden" role="status">{{ notice }}</p>
    <div v-if="conflicts.length" class="mb-3 rounded-lg bg-red-50 p-3 text-sm print:hidden" role="alert">
      <p class="font-bold">次の点が矛盾しているため、作成できません。</p>
      <ul class="list-disc pl-5"><li v-for="c in conflicts" :key="c">{{ c }}</li></ul>
    </div>

    <section v-if="!draft && !creating" class="card flex flex-col items-center gap-3 py-10 print:hidden" aria-label="シフトを作る">
      <button class="btn-primary px-6 py-2.5 text-base" :disabled="busy" @click="create"><WandSparkles class="size-5" />自動作成</button>
      <button class="btn" :disabled="busy" @click="run(() => saveDraft({}, {}))">空の表から手で作る</button>
      <p v-if="!previous" class="note flex items-center gap-1"><span class="badge">前月のシフトなし</span><HelpTip about="前月のシフトなし">月初の連続勤務と当直明けは、考えに入れずに作ります。</HelpTip></p>
    </section>

    <template v-if="plan">
      <section class="mb-3 print:hidden" aria-label="確認が必要な点">
        <div class="flex items-center gap-2 max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 max-md:py-1 md:flex-wrap">
          <span v-if="!kinds.length" class="badge badge-ok py-1"><Check class="size-4" />不足や違反はありません</span>
          <button v-for="k in kinds" :key="k.label" type="button" class="chip" :class="{ 'chip-error': k.severity === 'error' }" :aria-expanded="opened === k.label" @click="look(opened === k.label ? null : k.label)">
            <template v-if="k.severity === 'error'"><TriangleAlert class="size-4" /><span class="sr-only">違反: </span></template>{{ k.label }}<b v-if="k.count">{{ k.count }}</b></button>
        </div>
        <ul v-if="kind" class="mt-2 flex max-h-40 flex-wrap gap-x-1 gap-y-0.5 overflow-y-auto rounded-lg bg-white p-2 text-sm" :aria-label="`${kind.label}の内訳`">
          <li v-for="(i, n) in kind.issues" :key="n" :class="{ 'w-full': i.staffIds.length || i.day === null || kind.issues.length === 1 }">
            <button type="button" class="cursor-pointer rounded px-2 py-1 text-left hover:bg-slate-100 pointer-coarse:min-h-11" :class="{ 'bg-slate-200 font-bold': picked === i }" :aria-pressed="picked === i" :aria-label="issueText(i, problem)"
              @click="look(kind.label, picked === i ? null : i)">{{ i.staffIds.length || i.day === null || kind.issues.length === 1 ? issueText(i, problem) : `${i.day + 1}日${i.amount > 1 ? `（${i.amount}名）` : ''}` }}</button>
          </li>
        </ul>
      </section>

      <h1 class="hidden text-lg font-bold print:block">{{ monthLabel(month) }} シフト</h1>
      <section class="card mb-4 p-2 print:border-0 print:p-0" aria-label="シフト表">
        <div class="flex items-center gap-1 text-sm text-slate-600 print:hidden">
          <span>{{ creating ? '作成が終わるまで変更できません' : '欄を押して変更' }}</span>
          <HelpTip about="表の印">右上の印は本人の希望です。○は勤務、×は休み必須、△はできれば休み、免は当直・オンコールの免除。左下の錠は固定した予定で、作り直しても変わりません。</HelpTip>
          <template v-if="!previous"><span class="badge ml-auto">前月のシフトなし</span><HelpTip about="前月のシフトなし" end>月初の連続勤務と当直明けは、考えに入れていません。</HelpTip></template>
        </div>
        <ScheduleTable ref="table" :editable="!creating" :days="problem.days" :staff="problem.staff" :sections="problem.sections" :rows="rows"
          :locks="draft!.locks" :requests="requestDays" :focus="focus" @cell="(staffId, day) => { editing = { staffId, day } }">
          <template #footer>
            <tfoot class="print:hidden">
              <tr v-for="l in footer" :key="l.name">
                <th class="sticky left-0 z-10 whitespace-nowrap bg-white pr-2 text-left font-normal">{{ l.name }}</th>
                <td v-for="([n, need], d) in l.cells" :key="d" class="text-center" :class="n < need ? 'bg-red-100 font-bold text-red-800' : 'text-slate-600'">{{ n || need ? `${n}/${need}` : '' }}</td>
              </tr>
            </tfoot>
          </template>
        </ScheduleTable>
      </section>
    </template>

    <VersionList v-if="panel === 'versions'" :versions="versions!" :days="problem.days" :draft="plan ? snapshot : null" :current="published?.version ?? null" :busy="busy || creating" @restore="restore" @close="panel = null" />
    <AppDialog v-if="panel === 'message' && message" title="スタッフへの案内文" @close="panel = null"><CopyText :text="message" /></AppDialog>
    <PublishDialog v-if="publishing && plan" :errors="errors" :version="nextVersion" :changed="changedNames" :can-notify="hasNotify" :busy="busy" @publish="publish" @close="publishing = false" />
    <CellDialog v-if="editing && editingStaff && plan" :key="`${editing.staffId}-${editing.day}`" :problem="problem" :plan="plan" :staff="editingStaff" :day="editing.day" :locked="isLocked(editing.staffId, editing.day)" :busy="busy" @save="applyEdit" @swap="applySwap" @close="editing = null" />
  </template>
</template>
