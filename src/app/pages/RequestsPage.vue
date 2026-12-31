<script setup lang="ts">
import { MessageSquareText } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import type { RequestDoc } from '../../data/schema.ts'
import { addMonths, dayOfWeek, daysOfMonth, holidaysOf, monthLabel, thisMonth, WEEKDAYS } from '../../domain/calendar.ts'
import { REQUEST_LABEL, REQUEST_MARK, toggleRequest, wantsOff, type RequestType } from '../../domain/requests.ts'
import AppDialog from '../components/AppDialog.vue'
import CopyText from '../components/CopyText.vue'
import HelpTip from '../components/HelpTip.vue'
import MonthNav from '../components/MonthNav.vue'
import NumberField from '../components/NumberField.vue'
import RequestPicker from '../components/RequestPicker.vue'
import { hasNotify, session, tellStaff } from '../session.ts'
import { byOrder, useData } from '../useData.ts'
import { useOptimistic } from '../useOptimistic.ts'
import { useTask } from '../useTask.ts'

const { store, collection, document: watchDocument, loadError } = useData()
const { busy, error, run } = useTask()
const local = session.mode === 'local'
const month = ref(addMonths(thisMonth(), 1))
const days = computed(() => daysOfMonth(month.value))
const staff = collection('staff')
const period = watchDocument('periods', month)
const requests = collection('requests', () => ({ month: month.value }))
const active = computed(() => (staff.value ?? []).filter((s) => s.active).sort(byOrder))

// 募集の設定
const deadline = ref('')
const offTarget = ref(0)
const endOfDay = (date: string) => new Date(`${date}T23:59:59`)
const dateOf = (d: Date) => `${thisMonth(d)}-${String(d.getDate()).padStart(2, '0')}`
watch([month, period], ([, p]) => {
  if (p === undefined) return
  // 初期値: 締切は前月10日（過ぎていれば1週間後）、公休数は土日祝の日数
  const usual = `${addMonths(month.value, -1)}-10`
  const nextWeek = dateOf(new Date(Date.now() + 7 * 86_400_000))
  deadline.value = p?.deadline ? dateOf(p.deadline) : usual > dateOf(new Date()) ? usual : nextWeek
  offTarget.value = p?.offTarget ?? days.value.filter((d) => d.kind !== 'weekday').length
}, { immediate: true })
const notify = ref(true)
/** 募集を始めると開く。スタッフに送ってもらうため */
const showMessage = ref(false)
const savePeriod = () => run(async () => {
  const id = month.value, first = !period.value
  await store.commit([{ type: 'set', collection: 'periods', id,
    data: { deadline: local ? null : endOfDay(deadline.value), offTarget: offTarget.value } }])
  showMessage.value = first && !local
  if (first && hasNotify.value && notify.value) await tellStaff('opened', id)
})
const isOpen = computed(() => !!period.value?.deadline && period.value.deadline > new Date())

const message = computed(() => period.value?.deadline
  ? `${monthLabel(month.value)}の希望（休み、当直・オンコールの免除など）を入力してください。\n締切: ${period.value.deadline.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' })}\n${location.origin}/my-requests/${month.value}`
  : '')

// 希望の一覧
const { values, save } = useOptimistic<RequestDoc['days']>(() => Object.fromEntries((requests.value ?? []).map((r) => [r.id, r.days])), error)
const daysOf = (staffId: string) => values[`${month.value}_${staffId}`]
const type = ref<RequestType>('off')
/** 日ごとの、休み希望（×と△）の人数 */
const offs = computed(() => days.value.map((_, i) => active.value.filter((s) => { const t = daysOf(s.id)?.[i + 1]; return !!t && wantsOff(t) }).length))
const waiting = computed(() => active.value.filter((s) => !daysOf(s.id)))
function tap(staffId: string, day: number) {
  const id = `${month.value}_${staffId}`, data = { month: month.value, staffId, days: toggleRequest(daysOf(staffId) ?? {}, day, type.value) }
  void save(id, data.days, () => store.commit([{ type: 'set', collection: 'requests', id, data }]))
}
const holiday = (date: string) => holidaysOf(Number(date.slice(0, 4))).get(date)
</script>

<template>
  <div class="mb-3 flex flex-wrap items-center gap-2">
    <MonthNav title="休暇希望" :month="month" @go="(n) => { month = addMonths(month, n) }" />
    <span v-if="message" class="badge" :class="{ 'badge-ok': isOpen }">{{ isOpen ? '募集中' : '締め切りました' }}</span>
    <button v-if="isOpen" type="button" class="btn ml-auto" @click="showMessage = true"><MessageSquareText class="size-4" />スタッフへの案内文</button>
  </div>
  <p v-if="loadError || error" class="error mb-2" role="alert">{{ loadError || error }}</p>
  <p v-if="!staff || !requests || period === undefined" class="note">読み込み中…</p>
  <template v-else>
    <section class="card mb-4" :aria-label="local ? '公休数' : '募集'">
      <form class="flex flex-wrap items-center gap-4 text-sm" @submit.prevent="savePeriod">
        <label class="flex items-center gap-2">1人あたりの公休数 <NumberField v-model="offTarget" label="公休数" :max="31" />日</label>
        <label v-if="!local" class="flex items-center gap-2">希望の締切 <input v-model="deadline" class="input" type="date" required /></label>
        <label v-if="hasNotify && !period" class="flex items-center gap-2"><input v-model="notify" type="checkbox" class="size-5" />スタッフに通知する</label>
        <button class="btn-primary" :disabled="busy">{{ period ? '変更を保存' : local ? '保存' : '募集を始める' }}</button>
      </form>
    </section>

    <section class="card" aria-label="希望の一覧">
      <RequestPicker v-model="type" class="mb-2" />
      <p class="note flex items-center">種類を選んで、欄を押す（自動で保存）<HelpTip about="希望の入れ方">もう一度押すと消えます。休み希望（×と△）の前日には、当直もオンコールも入りません。</HelpTip></p>
      <p v-if="active.length" class="mb-2 text-sm">未入力 {{ waiting.length }}名<template v-if="waiting.length && waiting.length <= 10">: {{ waiting.map((s) => s.name).join('、') }}</template></p>
      <div class="overflow-x-auto">
        <table class="border-collapse text-sm">
          <thead>
            <tr>
              <th class="sticky left-0 bg-white"></th>
              <th v-for="(d, i) in days" :key="d.date" class="min-w-8 px-0.5 font-normal" :class="{ 'bg-slate-100': d.kind !== 'weekday' }" :title="holiday(d.date)">
                {{ i + 1 }}<br />{{ WEEKDAYS[dayOfWeek(d.date)] }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in active" :key="s.id">
              <th class="sticky left-0 whitespace-nowrap bg-white pr-3 text-left font-medium">{{ s.name }}</th>
              <td v-for="(d, i) in days" :key="d.date" class="border border-slate-200 p-0" :class="{ 'bg-slate-100': d.kind !== 'weekday' }">
                <button type="button" class="h-8 w-full cursor-pointer" :aria-label="`${s.name} ${i + 1}日: ${daysOf(s.id)?.[i + 1] ? REQUEST_LABEL[daysOf(s.id)![i + 1]!] : 'なし'}`"
                  @click="tap(s.id, i + 1)">{{ daysOf(s.id)?.[i + 1] ? REQUEST_MARK[daysOf(s.id)![i + 1]!] : '' }}</button>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <th class="sticky left-0 whitespace-nowrap bg-white pr-3 text-left font-normal">休み希望の人数</th>
              <td v-for="(d, i) in days" :key="d.date" class="border border-slate-200 text-center" :class="[{ 'bg-slate-100': d.kind !== 'weekday' }, offs[i] ? 'font-bold' : 'text-slate-400']"
                :aria-label="`${i + 1}日の休み希望 ${offs[i]}名`">{{ offs[i] }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
    <AppDialog v-if="showMessage && isOpen" title="スタッフへの案内文" @close="showMessage = false"><CopyText :text="message" /></AppDialog>
  </template>
</template>
