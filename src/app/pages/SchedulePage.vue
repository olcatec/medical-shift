<script setup lang="ts">
import { Ellipsis, EyeOff, History, LockOpen, MessageSquareText, RefreshCw, Send, Undo2, WandSparkles } from '@lucide/vue'
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { VersionDoc } from '../../data/schema.ts'
import { planOf, rowsOf } from '../../domain/build.ts'
import { addMonths, isMonth, monthLabel, thisMonth } from '../../domain/calendar.ts'
import { check, SHORTAGES, type Issue } from '../../domain/check.ts'
import { findConflicts } from '../../domain/conflicts.ts'
import { swapped, withCell } from '../../domain/edit.ts'
import { describeConflict, groupIssues, issueKinds } from '../../domain/label.ts'
import { publishedMessage } from '../../domain/message.ts'
import { headcounts } from '../../domain/staffing.ts'
import type { Cell, Plan } from '../../domain/types.ts'
import { diffShifts, lastPublished, publishWrites, sameSnapshot, snapshotOf } from '../../domain/versions.ts'
import { useAutoSchedule } from '../autoSchedule.ts'
import AppDialog from '../components/AppDialog.vue'
import CellDialog from '../components/CellDialog.vue'
import CopyText from '../components/CopyText.vue'
import CreatingCard from '../components/CreatingCard.vue'
import ExportItems from '../components/ExportItems.vue'
import HelpTip from '../components/HelpTip.vue'
import IssuePanel from '../components/IssuePanel.vue'
import MonthNav from '../components/MonthNav.vue'
import PageStatus from '../components/PageStatus.vue'
import PopMenu from '../components/PopMenu.vue'
import PublishDialog from '../components/PublishDialog.vue'
import ScheduleTable from '../components/ScheduleTable.vue'
import VersionList from '../components/VersionList.vue'
import { hasNotify, session, tellStaff } from '../session.ts'
import { useDraft } from '../useDraft.ts'
import { useExport } from '../useExport.ts'
import { useMonthPlan } from '../useMonthPlan.ts'
import { useTask } from '../useTask.ts'

const props = defineProps<{ month?: string }>()
const router = useRouter()
const month = computed(() => isMonth(props.month ?? '') ? props.month! : addMonths(thisMonth(), 1))
const go = (n: number) => router.push(`/schedule/${addMonths(month.value, n)}`)

const { store, loadError, loading, previous, problem, plan, rows, requestDays, draft, published, versions } = useMonthPlan(month)
const { busy, error, run } = useTask()
const auto = useAutoSchedule()

// 警告
const ORDER: Issue['code'][] = [...SHORTAGES, 'off-cut-over', 'affinity-strong', 'off-count']
const rank = (i: Issue) => (i.severity === 'error' ? -1 : ORDER.includes(i.code) ? ORDER.indexOf(i.code) : ORDER.length)
const issues = computed(() => groupIssues(plan.value ? check(problem.value!, plan.value) : [])
  .sort((a, b) => rank(a) - rank(b) || (a.day ?? -1) - (b.day ?? -1)))
const errors = computed(() => issues.value.filter((i) => i.severity === 'error').length)
const kinds = computed(() => (problem.value ? issueKinds(issues.value, problem.value) : []))
const shortages = computed(() => kinds.value.filter((k) => SHORTAGES.includes(k.issues[0]!.code)))
const focus = shallowRef<Issue[]>([])
const table = useTemplateRef('table'), panelOfIssues = useTemplateRef('issues')
const notice = ref('')
const conflicts = ref<string[]>([])
const editing = ref<{ staffId: string; day: number } | null>(null)
watch(month, () => { editing.value = null; publishing.value = false; panel.value = null; focus.value = []; notice.value = ''; conflicts.value = []; auto.cancel() })

const { save: saveDraft, undo: undoDraft, canUndo } = useDraft(store, month, draft)
const undo = () => run(async () => {
  panelOfIssues.value?.unpick()
  await undoDraft()
  notice.value = '1つ前に戻しました'
})

// 作成が終わると表が置き換わるため、その間の手直しは受け付けない
const creating = ref(false)
const create = () => run(async () => {
  creating.value = true
  try { await createDraft() } finally { creating.value = false }
})
async function createDraft() {
  const p = problem.value!, target = month.value
  notice.value = ''
  void panelOfIssues.value?.close()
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
  panelOfIssues.value?.unpick()
  const locks = { ...draft.value!.locks }
  for (const id of staffIds) {
    const others = (locks[id] ?? []).filter((d) => d !== day)
    locks[id] = locked ? [...others, day] : others
  }
  void run(() => saveDraft(rowsOf(problem.value!, next), locks))
}
const lockCount = computed(() => problem.value?.locks.filter((l) => isLocked(l.staffId, l.day)).length ?? 0)
const unlockAll = () => { if (confirm('固定をすべて外しますか？ 予定はそのまま残ります。')) { notice.value = ''; void run(() => saveDraft(rows.value, {})) } }

// 「⋯」から開く枠
const panel = ref<'versions' | 'message' | null>(null)
const exporter = useExport(() => ({
  month: month.value, days: problem.value!.days, staff: problem.value!.staff, sections: problem.value!.sections, rows: rows.value }))

// 公開
const snapshot = computed(() => snapshotOf(rows.value, problem.value?.staff ?? [], problem.value?.sections ?? []))
const changed = computed(() => !!published.value && !!plan.value && !sameSnapshot(published.value, snapshot.value))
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
/** PC版にはスタッフが開く画面がないので出さない */
const message = computed(() => (published.value && session.mode !== 'local' ? publishedMessage(month.value, published.value, versions.value ?? [], location.origin) : ''))
function restore(v: VersionDoc) {
  if (!confirm(`今の下書きを、第${v.version}版の内容に置き換えますか？ 公開中のシフトは変わりません。`)) return
  notice.value = ''
  void run(() => saveDraft(rowsOf(problem.value!, planOf(problem.value!, v.rows)), draft.value?.locks ?? {}))
}
function unpublish() {
  if (confirm('公開を取り消しますか？ スタッフから見えなくなります。作成中のシフトと、これまでの版は残ります。')) void run(() => store.commit([{ type: 'delete', collection: 'schedules', id: month.value }]))
}

const counts = computed(() => (problem.value && plan.value ? headcounts(problem.value, plan.value) : []))
</script>

<template>
  <div class="mb-3 flex flex-wrap items-center gap-2 print:hidden">
    <MonthNav title="シフト作成" :month="month" @go="go" />
    <template v-if="!loading && problem">
      <span v-if="published" class="badge badge-ok">{{ published.version ? `第${published.version}版 ` : '' }}公開中</span>
      <span v-else-if="draft" class="badge">未公開</span>
      <span v-if="published && changed" class="badge badge-warn">未公開の変更あり</span>
      <div class="ml-auto flex flex-wrap items-center gap-2" role="group" aria-label="操作">
        <template v-if="draft && auto.seconds.value === null">
          <button v-if="canUndo" class="btn" :disabled="busy" @click="undo"><Undo2 class="size-4" /><span class="max-md:sr-only">1つ戻す</span></button>
          <button class="btn" :disabled="busy" @click="create"><RefreshCw class="size-4" />作り直す</button>
          <button class="btn-primary" :disabled="busy || (!!published && !changed)" @click="publishing = true"><Send class="size-4" />{{ published ? '変更を公開' : '公開する' }}</button>
        </template>
        <PopMenu v-if="auto.seconds.value === null && (draft || published || versions!.length)" label="ほかの操作" button-class="btn px-2" panel-class="right-0 top-full mt-1 w-60 p-2">
          <template #button><Ellipsis class="size-4.5" /></template>
          <button v-if="message && !changed" type="button" class="menu-item" @click="panel = 'message'"><MessageSquareText class="size-4.5" />スタッフへの案内文</button>
          <button v-if="versions!.length" type="button" class="menu-item" @click="panel = 'versions'"><History class="size-4.5" />公開した版（{{ versions!.length }}）</button>
          <button v-if="lockCount" type="button" class="menu-item" :disabled="busy" @click="unlockAll"><LockOpen class="size-4.5" />固定をすべて外す（{{ lockCount }}件）</button>
          <ExportItems v-if="plan" :exporter="exporter" />
          <button v-if="published" type="button" class="menu-item text-red-700" :disabled="busy" @click="unpublish"><EyeOff class="size-4.5" />公開を取り消す</button>
        </PopMenu>
      </div>
    </template>
  </div>
  <PageStatus :error="loadError || error || exporter.error.value" :loading="loading" />
  <p v-if="!loading && !problem">先に<RouterLink to="/setup" class="text-teal-800 underline">初期設定</RouterLink>をしてください。</p>
  <template v-else-if="problem">
    <p v-if="notice" class="mb-3 text-sm print:hidden" role="status">{{ notice }}</p>
    <div v-if="conflicts.length" class="mb-3 rounded-lg bg-red-50 p-3 text-sm print:hidden" role="alert">
      <p class="font-bold">次の点が矛盾しているため、作成できません。</p>
      <ul class="list-disc pl-5"><li v-for="c in conflicts" :key="c">{{ c }}</li></ul>
    </div>

    <CreatingCard v-if="auto.seconds.value !== null" :seconds="auto.seconds.value" :large="!draft" @cancel="auto.cancel()" />
    <section v-if="!draft && !creating" class="card flex flex-col items-center gap-3 py-10 print:hidden" aria-label="シフトを作る">
      <button class="btn-primary px-6 py-2.5 text-base" :disabled="busy" @click="create"><WandSparkles class="size-5" />自動作成</button>
      <button class="btn" :disabled="busy" @click="run(() => saveDraft({}, {}))">空の表から手で作る</button>
      <p v-if="!previous" class="note flex items-center gap-1"><span class="badge">前月のシフトなし</span><HelpTip about="前月のシフトなし">月初の連続勤務と当直明けは、考えに入れずに作ります。</HelpTip></p>
    </section>

    <template v-if="plan">
      <IssuePanel :key="month" ref="issues" v-model:focus="focus" :kinds="kinds" :problem="problem" @reveal="table?.reveal($event)" />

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
              <tr v-for="l in counts" :key="l.name">
                <th class="name-cell font-normal">{{ l.name }}</th>
                <td v-for="([n, need], d) in l.cells" :key="d" class="text-center" :class="n < need ? 'bg-red-100 font-bold text-red-800' : 'text-slate-600'">{{ n || need ? `${n}/${need}` : '' }}</td>
              </tr>
            </tfoot>
          </template>
        </ScheduleTable>
      </section>
    </template>

    <VersionList v-if="panel === 'versions'" :versions="versions!" :days="problem.days" :draft="plan ? snapshot : null" :current="published?.version ?? null" :busy="busy || creating" @restore="restore" @close="panel = null" />
    <AppDialog v-if="panel === 'message' && message" title="スタッフへの案内文" @close="panel = null"><CopyText :text="message" /></AppDialog>
    <PublishDialog v-if="publishing && plan" :month="month" :errors="errors" :shortages="shortages" :version="nextVersion" :changed="changedNames" :can-notify="hasNotify" :busy="busy" @publish="publish" @close="publishing = false" />
    <CellDialog v-if="editing && editingStaff && plan" :key="`${editing.staffId}-${editing.day}`" :problem="problem" :plan="plan" :staff="editingStaff" :day="editing.day" :locked="isLocked(editing.staffId, editing.day)" :busy="busy" @save="applyEdit" @swap="applySwap" @close="editing = null" />
  </template>
</template>
