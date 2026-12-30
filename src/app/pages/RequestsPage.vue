<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { RequestDoc } from '../../data/schema.ts'
import { addMonths, dayOfWeek, daysOfMonth, holidaysOf, monthLabel, thisMonth, WEEKDAYS } from '../../domain/calendar.ts'
import { cycleRequest, REQUEST_LABEL, REQUEST_MARK } from '../../domain/requests.ts'
import NumberField from '../components/NumberField.vue'
import { session } from '../session.ts'
import { byOrder, useData } from '../useData.ts'
import { describeError, useTask } from '../useTask.ts'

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
const savePeriod = () => run(() => store.commit([{ type: 'set', collection: 'periods', id: month.value,
  data: { deadline: local ? null : endOfDay(deadline.value), offTarget: offTarget.value } }]))
const isOpen = computed(() => !!period.value?.deadline && period.value.deadline > new Date())

const message = computed(() => period.value?.deadline
  ? `${monthLabel(month.value)}の休暇希望を入力してください。\n締切: ${period.value.deadline.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' })}\n${location.origin}/my-requests/${month.value}`
  : '')
const copied = ref(false)
watch(message, () => { copied.value = false })
const copy = () => run(async () => { await navigator.clipboard.writeText(message.value); copied.value = true })

// 希望の一覧。続けてタップできるよう、保存を待たずに反映する
const edited = reactive<Record<string, RequestDoc['days']>>({})
watch(requests, (v) => {
  for (const id of Object.keys(edited)) delete edited[id]
  for (const r of v ?? []) edited[r.staffId] = r.days
}, { immediate: true })
const waiting = computed(() => active.value.filter((s) => !edited[s.id]))
function tap(staffId: string, day: number) {
  const before = edited[staffId], next = cycleRequest(before ?? {}, day)
  edited[staffId] = next
  error.value = ''
  store.commit([{ type: 'set', collection: 'requests', id: `${month.value}_${staffId}`, data: { month: month.value, staffId, days: next } }])
    .catch((e) => {
      if (edited[staffId] === next) { if (before) edited[staffId] = before; else delete edited[staffId] }
      error.value = describeError(e)
    })
}
const holiday = (date: string) => holidaysOf(Number(date.slice(0, 4))).get(date)
</script>

<template>
  <div class="mb-4 flex items-center gap-3">
    <h1 class="text-xl font-bold">休暇希望</h1>
    <button class="btn" aria-label="前の月" @click="month = addMonths(month, -1)">‹</button>
    <span class="font-bold">{{ monthLabel(month) }}</span>
    <button class="btn" aria-label="次の月" @click="month = addMonths(month, 1)">›</button>
  </div>
  <p v-if="loadError || error" class="error mb-2" role="alert">{{ loadError || error }}</p>
  <p v-if="!staff || !requests || period === undefined" class="note">読み込み中…</p>
  <template v-else>
    <section class="card mb-4" :aria-label="local ? '公休数' : '募集'">
      <form class="flex flex-wrap items-center gap-4 text-sm" @submit.prevent="savePeriod">
        <label class="flex items-center gap-2">1人あたりの公休数 <NumberField v-model="offTarget" label="公休数" :max="31" />日</label>
        <label v-if="!local" class="flex items-center gap-2">希望の締切 <input v-model="deadline" class="input" type="date" required /></label>
        <button class="btn-primary" :disabled="busy">{{ period ? '変更を保存' : local ? '保存' : '募集を始める' }}</button>
      </form>
      <div v-if="message" class="mt-3 border-t border-slate-200 pt-3">
        <p class="note mb-1">{{ isOpen ? '募集中です。次の案内をスタッフに送ってください。' : '締め切りました。以降の変更はこの画面で行えます。' }}</p>
        <template v-if="isOpen">
          <pre class="mb-2 whitespace-pre-wrap rounded bg-slate-50 p-2 font-sans text-sm" aria-label="案内文">{{ message }}</pre>
          <button class="btn" @click="copy">{{ copied ? 'コピーしました' : '案内文をコピー' }}</button>
        </template>
      </div>
    </section>

    <section class="card" aria-label="希望の一覧">
      <p class="note mb-1">欄をタップすると、なし →
        <template v-for="(l, k) in REQUEST_LABEL" :key="k">{{ REQUEST_MARK[k] }} {{ l }} → </template>なし の順に変わります。変更は自動で保存されます。</p>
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
                <button type="button" class="h-8 w-full cursor-pointer" :aria-label="`${s.name} ${i + 1}日: ${edited[s.id]?.[i + 1] ? REQUEST_LABEL[edited[s.id]![i + 1]!] : 'なし'}`"
                  @click="tap(s.id, i + 1)">{{ edited[s.id]?.[i + 1] ? REQUEST_MARK[edited[s.id]![i + 1]!] : '' }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </template>
</template>
