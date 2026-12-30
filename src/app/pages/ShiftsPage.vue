<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { addMonths, dayOfWeek, daysOfMonth, monthLabel, thisMonth } from '../../domain/calendar.ts'
import { isOff } from '../../domain/check.ts'
import { cellText } from '../../domain/label.ts'
import { netChanges } from '../../domain/versions.ts'
import ExportButtons from '../components/ExportButtons.vue'
import ScheduleTable from '../components/ScheduleTable.vue'
import { session } from '../session.ts'
import { useData } from '../useData.ts'

const props = defineProps<{ month?: string }>()
const router = useRouter()
const month = computed(() => /^\d{4}-(0[1-9]|1[0-2])$/.test(props.month ?? '') ? props.month! : thisMonth())
const go = (n: number) => router.push(`/shifts/${addMonths(month.value, n)}`)
const { document: watchDocument, loadError } = useData()
const schedule = watchDocument('schedules', month)
const days = computed(() => daysOfMonth(month.value))
const blanks = computed(() => (dayOfWeek(days.value[0]!.date) + 6) % 7)
const me = session.current!.staffId
const mine = computed(() => (me ? schedule.value?.rows[me] : undefined))
// 公開のあとに変わった日
const logs = computed(() => schedule.value?.changes ?? [])
const changed = computed(() => Object.fromEntries([...new Set(logs.value.flatMap((l) => Object.keys(l.staff)))]
  .map((id) => [id, netChanges(logs.value, id).map((c) => c.day - 1)])))
const time = (d: Date) => d.toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <h1 class="text-xl font-bold">{{ monthLabel(month) }}のシフト</h1>
    <button class="btn print:hidden" aria-label="前の月" @click="go(-1)">‹</button>
    <button class="btn print:hidden" aria-label="次の月" @click="go(1)">›</button>
    <span v-if="schedule" class="note">{{ schedule.version ? `第${schedule.version}版　` : '' }}{{ time(schedule.updatedAt) }} 公開</span>
  </div>
  <p v-if="loadError" class="error" role="alert">{{ loadError }}</p>
  <p v-else-if="schedule === undefined" class="note">読み込み中…</p>
  <p v-else-if="schedule === null">まだ公開されていません。</p>
  <template v-else>
    <section v-if="logs.length" class="card mb-4 max-w-2xl border-orange-300 text-sm print:hidden" aria-label="公開後の変更">
      <h2 class="mb-1 text-base font-bold">公開後の変更</h2>
      <p class="note mb-2">変わった日には「変」の印が付いています。</p>
      <ul class="flex flex-col gap-2">
        <li v-for="l in logs" :key="l.version"><span class="font-medium">第{{ l.version }}版</span>　{{ time(l.at) }}<template v-if="l.note">　{{ l.note }}</template>
          <ul v-if="me && l.staff[me]" class="mt-1 pl-4">
            <li v-for="c in l.staff[me]" :key="c.day" class="font-medium">{{ c.day }}日: {{ c.before }} → {{ c.after }}</li>
          </ul>
          <p v-else-if="mine" class="pl-4 text-slate-600">あなたの予定に変更はありません。</p>
        </li>
      </ul>
    </section>
    <section v-if="mine" class="card mb-4 max-w-2xl print:hidden" aria-label="自分のシフト">
      <h2 class="mb-2 font-bold">自分のシフト</h2>
      <div class="grid grid-cols-7 gap-1 text-center">
        <span v-for="w in ['月', '火', '水', '木', '金', '土', '日']" :key="w" class="text-sm text-slate-600">{{ w }}</span>
        <span v-for="n in blanks" :key="`b${n}`"></span>
        <div v-for="(d, i) in days" :key="d.date" class="min-h-16 rounded border border-slate-200 p-0.5 text-xs" :class="mine[i]?.night ? 'bg-indigo-100' : mine[i] && isOff(mine[i]!) ? 'bg-slate-100 text-slate-600' : 'bg-white'">
          <span v-if="me && changed[me]?.includes(i)" class="float-right rounded bg-orange-600 px-1 text-white">変</span>
          <div :class="{ 'text-red-700': d.kind === 'sunday' || d.kind === 'holiday', 'text-blue-700': d.kind === 'saturday' }">{{ i + 1 }}</div>
          <div v-for="l in mine[i] ? cellText(mine[i]!, schedule.sections) : []" :key="l" class="font-medium">{{ l }}</div>
        </div>
      </div>
    </section>
    <section class="card print:border-0 print:p-0" aria-label="全体のシフト">
      <div class="mb-3 flex gap-2 print:hidden"><ExportButtons :month="month" :days="days" :staff="schedule.staff" :sections="schedule.sections" :rows="schedule.rows" /></div>
      <ScheduleTable :days="days" :staff="schedule.staff" :sections="schedule.sections" :rows="schedule.rows" :mine="me" :changed="changed" />
    </section>
  </template>
</template>
