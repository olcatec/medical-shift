<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { addMonths, dayOfWeek, daysOfMonth, monthLabel, thisMonth } from '../../domain/calendar.ts'
import { isOff } from '../../domain/check.ts'
import type { Cell } from '../../domain/types.ts'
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
const name = (id: string) => schedule.value?.sections.find((k) => k.id === id)?.name ?? ''
const lines = (c: Cell) => [
  c.after ? '当直明け' : isOff(c) ? '休み' : c.sectionId ? name(c.sectionId) : '', c.night ? '当直' : '', c.onCall ? `待機: ${name(c.onCall)}` : '',
].filter(Boolean)
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <h1 class="text-xl font-bold">{{ monthLabel(month) }}のシフト</h1>
    <button class="btn print:hidden" aria-label="前の月" @click="go(-1)">‹</button>
    <button class="btn print:hidden" aria-label="次の月" @click="go(1)">›</button>
    <span v-if="schedule" class="note">{{ schedule.updatedAt.toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' }) }} 公開</span>
  </div>
  <p v-if="loadError" class="error" role="alert">{{ loadError }}</p>
  <p v-else-if="schedule === undefined" class="note">読み込み中…</p>
  <p v-else-if="schedule === null">まだ公開されていません。</p>
  <template v-else>
    <section v-if="mine" class="card mb-4 max-w-2xl print:hidden" aria-label="自分のシフト">
      <h2 class="mb-2 font-bold">自分のシフト</h2>
      <div class="grid grid-cols-7 gap-1 text-center">
        <span v-for="w in ['月', '火', '水', '木', '金', '土', '日']" :key="w" class="text-sm text-slate-600">{{ w }}</span>
        <span v-for="n in blanks" :key="`b${n}`"></span>
        <div v-for="(d, i) in days" :key="d.date" class="min-h-16 rounded border border-slate-200 p-0.5 text-xs" :class="mine[i]?.night ? 'bg-indigo-100' : mine[i] && isOff(mine[i]!) ? 'bg-slate-100 text-slate-600' : 'bg-white'">
          <div :class="{ 'text-red-700': d.kind === 'sunday' || d.kind === 'holiday', 'text-blue-700': d.kind === 'saturday' }">{{ i + 1 }}</div>
          <div v-for="l in mine[i] ? lines(mine[i]!) : []" :key="l" class="font-medium">{{ l }}</div>
        </div>
      </div>
    </section>
    <section class="card print:border-0 print:p-0" aria-label="全体のシフト">
      <div class="mb-3 flex gap-2 print:hidden"><ExportButtons :month="month" :days="days" :staff="schedule.staff" :sections="schedule.sections" :rows="schedule.rows" /></div>
      <ScheduleTable :days="days" :staff="schedule.staff" :sections="schedule.sections" :rows="schedule.rows" :mine="me" />
    </section>
  </template>
</template>
