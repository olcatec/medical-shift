<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { addMonths, dayOfWeek, daysOfMonth, monthLabel, thisMonth, WEEKDAYS } from '../../domain/calendar.ts'
import { isMet, isOff } from '../../domain/check.ts'
import { cellText } from '../../domain/label.ts'
import { eventsOf, googleUrl } from '../../domain/ics.ts'
import { REQUEST_LABEL, REQUEST_MARK } from '../../domain/requests.ts'
import type { Cell } from '../../domain/types.ts'
import { netChanges } from '../../domain/versions.ts'
import CalendarExport from '../components/CalendarExport.vue'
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

// 自分の希望と、そのとおりになったか
const wishes = me ? watchDocument('requests', () => `${month.value}_${me}`) : ref(null)
const wish = (i: number) => {
  const type = wishes.value?.days[i + 1], cell = mine.value?.[i]
  return type && cell ? { mark: REQUEST_MARK[type], met: isMet(type, cell), label: `希望: ${REQUEST_LABEL[type]}` } : null
}
const met = computed(() => { const all = days.value.flatMap((_, i) => wish(i) ?? []); return { all: all.length, met: all.filter((w) => w.met).length } })

// 選んだ日に、だれがどこにいるか
const today = computed(() => month.value === thisMonth() ? new Date().getDate() - 1 : null)
const picked = ref<number | null>(null)
watch(month, () => { picked.value = today.value }, { immediate: true })
const detail = computed(() => {
  const s = schedule.value, i = picked.value
  if (!s || i === null) return null
  const who = (f: (c: Cell) => boolean) => s.staff.filter((x) => { const c = s.rows[x.id]?.[i]; return !!c && f(c) }).map((x) => x.name).join('、')
  return {
    groups: [{ name: '当直', who: who((c) => c.night) }, ...s.sections.map((k) => ({ name: `待機: ${k.name}`, who: who((c) => c.onCall === k.id) })),
      ...s.sections.map((k) => ({ name: k.name, who: who((c) => c.sectionId === k.id) }))].filter((g) => g.who),
    event: mine.value ? eventsOf(month.value, mine.value, s.sections).find((e) => e.date === days.value[i]!.date) : undefined,
  }
})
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
      <h2 class="mb-1 font-bold">自分のシフト</h2>
      <p class="note mb-2">日付を押すと、その日のメンバーが出ます。<template v-if="met.all">右下の印は自分の希望です。{{ met.all }}日のうち{{ met.met }}日が希望どおりです<template v-if="met.met < met.all">（赤は、希望どおりにならなかった日）</template>。</template></p>
      <div class="grid grid-cols-7 gap-1 text-center">
        <span v-for="w in ['月', '火', '水', '木', '金', '土', '日']" :key="w" class="text-sm text-slate-600">{{ w }}</span>
        <span v-for="n in blanks" :key="`b${n}`"></span>
        <button v-for="(d, i) in days" :key="d.date" type="button" class="relative flex min-h-16 cursor-pointer flex-col items-center rounded border p-0.5 pb-4 text-xs" :aria-pressed="picked === i" :aria-current="today === i ? 'date' : undefined"
          :class="[mine[i]?.night ? 'bg-indigo-100' : mine[i] && isOff(mine[i]!) ? 'bg-slate-100 text-slate-600' : 'bg-white', picked === i ? 'border-teal-700 ring-2 ring-teal-700' : 'border-slate-200']" @click="picked = picked === i ? null : i">
          <div :class="{ 'rounded-full bg-teal-700 px-1.5 font-bold text-white': today === i, 'text-red-700': today !== i && (d.kind === 'sunday' || d.kind === 'holiday'), 'text-blue-700': today !== i && d.kind === 'saturday' }">{{ i + 1 }}<span v-if="today === i" class="sr-only">（今日）</span></div>
          <div v-for="l in mine[i] ? cellText(mine[i]!, schedule.sections) : []" :key="l" class="font-medium">{{ l }}</div>
          <span v-if="me && changed[me]?.includes(i)" class="absolute bottom-0 left-0 rounded bg-orange-600 px-0.5 text-white">変</span>
          <span v-if="wish(i)" class="absolute bottom-0 right-0.5 font-bold" :class="wish(i)!.met ? 'text-teal-800' : 'text-red-700'"><span aria-hidden="true">{{ wish(i)!.mark }}</span><span class="sr-only">{{ wish(i)!.label }}{{ wish(i)!.met ? '（希望どおり）' : '（希望どおりではありません）' }}</span></span>
        </button>
      </div>
      <div v-if="detail && picked !== null" class="mt-3 rounded bg-slate-50 p-3 text-sm" role="region" aria-label="選んだ日のメンバー">
        <h3 class="mb-1 font-bold">{{ Number(month.slice(5)) }}月{{ picked + 1 }}日（{{ WEEKDAYS[dayOfWeek(days[picked]!.date)] }}）</h3>
        <dl v-if="detail.groups.length" class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1"><template v-for="g in detail.groups" :key="g.name"><dt class="font-medium">{{ g.name }}</dt><dd>{{ g.who }}</dd></template></dl>
        <p v-else class="note">この日の勤務者はいません。</p>
        <a v-if="detail.event" :href="googleUrl(detail.event)" target="_blank" rel="noreferrer" class="btn mt-2 inline-block">この日の予定をGoogleカレンダーに追加</a>
      </div>
      <CalendarExport :month="month" :schedule="schedule" :me="me" />
    </section>
    <section class="card print:border-0 print:p-0" aria-label="全体のシフト">
      <div class="mb-3 flex gap-2 print:hidden"><ExportButtons :month="month" :days="days" :staff="schedule.staff" :sections="schedule.sections" :rows="schedule.rows" /></div>
      <CalendarExport v-if="!mine" class="mb-3" :month="month" :schedule="schedule" :me="null" />
      <ScheduleTable :days="days" :staff="schedule.staff" :sections="schedule.sections" :rows="schedule.rows" :mine="me" :changed="changed" />
    </section>
  </template>
</template>
