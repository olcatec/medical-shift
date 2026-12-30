<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { DraftDoc, VersionDoc } from '../../data/schema.ts'
import { buildProblem, planOf, rowsOf, type Rows } from '../../domain/build.ts'
import { addMonths, monthLabel, thisMonth } from '../../domain/calendar.ts'
import { check, onCallNeed, type Issue } from '../../domain/check.ts'
import { findConflicts } from '../../domain/conflicts.ts'
import { swapped, withCell } from '../../domain/edit.ts'
import { describeConflict, describeIssue, groupIssues } from '../../domain/label.ts'
import type { Cell, Plan } from '../../domain/types.ts'
import { diffShifts, lastPublished, publishWrites, snapshotOf } from '../../domain/versions.ts'
import { useAutoSchedule } from '../autoSchedule.ts'
import CellDialog from '../components/CellDialog.vue'
import CopyText from '../components/CopyText.vue'
import ExportButtons from '../components/ExportButtons.vue'
import PublishDialog from '../components/PublishDialog.vue'
import ScheduleTable from '../components/ScheduleTable.vue'
import VersionList from '../components/VersionList.vue'
import { hasNotify, session, useCloud } from '../session.ts'
import { useData } from '../useData.ts'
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
const focus = shallowRef<Issue | null>(null)
const showAll = ref(false)
const notice = ref('')
const conflicts = ref<string[]>([])
const editing = ref<{ staffId: string; day: number } | null>(null)
watch(month, () => { editing.value = null; publishing.value = false; focus.value = null; notice.value = ''; conflicts.value = []; showAll.value = false; auto.cancel() })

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
  focus.value = null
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
  notice.value = broken ? `作成しましたが、必ず守る条件を満たせない点が${broken}件あります。下の「確認が必要な点」を見てください`
    : result.status === 'optimal' ? '作成しました' : '時間内に見つかった最も良い案です。もう一度作成すると改善することがあります'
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
  const locks = { ...draft.value!.locks }
  for (const id of staffIds) {
    const others = (locks[id] ?? []).filter((d) => d !== day)
    locks[id] = locked ? [...others, day] : others
  }
  void run(() => saveDraft(rowsOf(problem.value!, next), locks))
}
const lockCount = computed(() => problem.value?.locks.filter((l) => isLocked(l.staffId, l.day)).length ?? 0)
const unlockAll = () => { if (confirm('固定をすべて外しますか？ 予定はそのまま残ります。')) void run(() => saveDraft(rows.value, {})) }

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
  if (notify) await useCloud().access.sendNotice(session.current!.facilityId!, 'published', target, version)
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
  <div class="mb-4 flex flex-wrap items-center gap-3 print:hidden">
    <h1 class="text-xl font-bold">シフト作成</h1>
    <button class="btn" aria-label="前の月" @click="go(-1)">‹</button>
    <span class="font-bold">{{ monthLabel(month) }}</span>
    <button class="btn" aria-label="次の月" @click="go(1)">›</button>
  </div>
  <p v-if="loadError || error" class="error mb-2" role="alert">{{ loadError || error }}</p>
  <p v-if="loading" class="note">読み込み中…</p>
  <p v-else-if="!problem">先に<RouterLink to="/setup" class="text-teal-800 underline">初期設定</RouterLink>をしてください。</p>
  <template v-else>
    <section class="card mb-4 print:hidden" aria-label="操作">
      <div class="flex flex-wrap items-center gap-2">
        <template v-if="auto.seconds.value !== null">
          <span role="status">作成中… {{ auto.seconds.value }}秒</span>
          <button class="btn" @click="auto.cancel()">中止</button>
          <span class="note">30名で30秒ほどかかります。古いPCではさらにかかります。</span>
        </template>
        <template v-else>
          <button class="btn-primary" :disabled="busy" @click="create">{{ draft ? '作り直す' : '自動作成' }}</button>
          <button v-if="!draft" class="btn" :disabled="busy" @click="run(() => saveDraft({}, {}))">空の表から手で作る</button>
          <template v-else>
            <button class="btn" :disabled="busy || (!!published && !changed)" @click="publishing = true">{{ published ? '変更を公開' : '公開する' }}</button>
            <button v-if="published" class="btn" :disabled="busy" @click="unpublish">公開を取り消す</button>
            <button v-if="lockCount" class="btn" :disabled="busy" @click="unlockAll">固定をすべて外す（{{ lockCount }}件）</button>
            <ExportButtons :month="month" :days="problem.days" :staff="problem.staff" :sections="problem.sections" :rows="rows" />
          </template>
        </template>
      </div>
      <p class="note mt-2">
        <template v-if="published">{{ published.version ? `第${published.version}版を` : '' }}公開中です。{{ changed ? '公開後に変更があります。スタッフにはまだ見えません。' : '' }}</template>
        <template v-else-if="draft">まだ公開していません。</template>
        <template v-if="!previous"> 前月のシフトがないため、月初の連勤と当直明けは考慮していません。</template>
        <span v-if="notice" role="status"> {{ notice }}</span>
      </p>
      <details v-if="message && !changed" class="mt-3 text-sm"><summary class="cursor-pointer">スタッフに送る案内文</summary><div class="mt-2"><CopyText :text="message" /></div></details>
      <div v-if="conflicts.length" class="mt-3 rounded bg-red-50 p-3 text-sm" role="alert">
        <p class="font-bold">次の点が矛盾しているため、作成できません。</p>
        <ul class="list-disc pl-5"><li v-for="c in conflicts" :key="c">{{ c }}</li></ul>
      </div>
    </section>

    <template v-if="plan">
      <h1 class="hidden text-lg font-bold print:block">{{ monthLabel(month) }} シフト</h1>
      <section class="card mb-4 print:border-0 print:p-0" aria-label="シフト表">
        <p class="note mb-2 print:hidden">{{ creating ? '作成が終わるまで変更できません。' : '欄を押すと変更できます。' }}右上の印は本人の希望、🔒は固定した予定です。</p>
        <ScheduleTable :editable="!creating" :days="problem.days" :staff="problem.staff" :sections="problem.sections" :rows="rows"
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

      <section class="card print:hidden" aria-label="確認が必要な点">
        <h2 class="mb-2 font-bold">確認が必要な点（{{ issues.length }}件）</h2>
        <p v-if="issues.length === 0" class="note">ありません。</p>
        <ul class="text-sm">
          <li v-for="(i, n) in showAll ? issues : issues.slice(0, 20)" :key="n">
            <button class="cursor-pointer py-1 text-left hover:underline" :class="{ 'font-bold text-red-700': i.severity === 'error', underline: focus === i }" @click="focus = focus === i ? null : i">
              {{ i.severity === 'error' ? '違反: ' : '' }}{{ i.code === 'section-switch' ? `${i.day! + 1}日の週 ` : i.day !== null ? `${i.day + 1}日 ` : '' }}{{ describeIssue(i, problem) }}</button>
          </li>
        </ul>
        <button v-if="issues.length > 20" class="btn mt-2" @click="showAll = !showAll">{{ showAll ? '一部だけ表示' : 'すべて表示' }}</button>
      </section>
    </template>

    <VersionList v-if="versions!.length" :key="month" class="mt-4" :versions="versions!" :days="problem.days" :draft="plan ? snapshot : null" :current="published?.version ?? null" :busy="busy || creating" @restore="restore" />

    <PublishDialog v-if="publishing && plan" :errors="errors" :version="nextVersion" :changed="changedNames" :can-notify="hasNotify" :busy="busy" @publish="publish" @close="publishing = false" />
    <CellDialog v-if="editing && editingStaff && plan" :key="`${editing.staffId}-${editing.day}`" :problem="problem" :plan="plan" :staff="editingStaff" :day="editing.day" :locked="isLocked(editing.staffId, editing.day)" :busy="busy" @save="applyEdit" @swap="applySwap" @close="editing = null" />
  </template>
</template>
