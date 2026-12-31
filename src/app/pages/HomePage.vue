<script setup lang="ts">
import { CalendarDays, ChevronRight, Moon, Phone, WandSparkles } from '@lucide/vue'
import { computed, onUnmounted, ref } from 'vue'
import { addMonths, dayOfWeek, thisMonth, WEEKDAYS } from '../../domain/calendar.ts'
import { dutiesOf, type Duty } from '../../domain/duties.ts'
import { netChanges } from '../../domain/versions.ts'
import MyRequestLink from '../components/MyRequestLink.vue'
import PlannerCard from '../components/PlannerCard.vue'
import PushCard from '../components/PushCard.vue'
import { isPlanner, session } from '../session.ts'
import { useData } from '../useData.ts'

const { collection, document: watchDocument, loadError } = useData()
const settings = watchDocument('settings', 'main')
const periods = collection('periods')
// 開いたままにしても、次に見たときには今日の内容になるようにする
const now = ref(new Date())
const refresh = () => { if (!document.hidden) now.value = new Date() }
document.addEventListener('visibilitychange', refresh)
onUnmounted(() => document.removeEventListener('visibilitychange', refresh))
const month = computed(() => thisMonth(now.value))
const next = computed(() => addMonths(month.value, 1))
const ready = computed(() => settings.value?.setupStep === null)
const open = computed(() => (periods.value ?? []).filter((p) => p.deadline && p.deadline > now.value))

// 公開されたシフトと、自分の直近の勤務
const me = session.current!.staffId
const thisShift = watchDocument('schedules', month)
const nextShift = watchDocument('schedules', next)
const loaded = computed(() => thisShift.value !== undefined && nextShift.value !== undefined)
const today = computed(() => `${month.value}-${String(now.value.getDate()).padStart(2, '0')}`)
const duties = computed(() => (me && loaded.value ? dutiesOf({ [month.value]: thisShift.value!, [next.value]: nextShift.value! }, me, today.value) : null))
const dateLabel = ({ day }: Duty) => `${Number(day.date.slice(5, 7))}/${Number(day.date.slice(8))}（${WEEKDAYS[dayOfWeek(day.date)]}）`
/** いちばん大きく出す勤務。月の初めの公開前などは、明日だけ分かることがある */
const main = computed(() => duties.value?.today ? { name: '今日', duty: duties.value.today } : duties.value?.tomorrow ? { name: '明日', duty: duties.value.tomorrow } : null)
const upcoming = computed(() => [{ name: '次の当直', icon: Moon, duty: duties.value?.night }, { name: '次のオンコール', icon: Phone, duty: duties.value?.onCall }]
  .flatMap(({ duty, ...x }) => (duty ? [{ ...x, duty }] : [])))
const shifts = computed(() => [{ month: month.value, doc: thisShift.value }, { month: next.value, doc: nextShift.value }].map(({ month, doc }) => ({
  month, doc, changed: me && doc?.changes ? netChanges(doc.changes, me).filter((c) => `${month}-${String(c.day).padStart(2, '0')}` >= today.value).length : 0 })))
</script>

<template>
  <h1 class="title">{{ session.current?.facility.name || 'シフト作成' }}</h1>
  <p v-if="loadError" class="error" role="alert">{{ loadError }}</p>
  <p v-if="settings === undefined || !periods" class="note">読み込み中…</p>
  <div v-else class="flex max-w-3xl flex-col gap-3">
    <section v-if="isPlanner && !ready" class="card flex flex-wrap items-center gap-3">
      <RouterLink to="/setup" class="btn-primary px-5 py-2.5"><WandSparkles class="size-4.5" />{{ settings ? '続きから始める' : '初期設定を始める' }}</RouterLink>
      <RouterLink v-if="!settings" to="/demo" class="btn">先にデモを試す</RouterLink>
      <span class="note">{{ settings ? '初期設定の途中です' : '質問に答えるだけで終わります' }}</span>
    </section>
    <PlannerCard v-else-if="isPlanner" :month="month" :now="now" :current="thisShift" :next="nextShift" />

    <section v-if="me && duties" class="flex flex-col gap-3" aria-label="自分の勤務">
      <div v-if="main" class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 rounded-xl bg-teal-700 p-4 text-white">
        <p>{{ main.name }} {{ dateLabel(main.duty) }}<br /><b class="text-3xl leading-tight">{{ main.duty.text }}</b></p>
        <p v-if="duties.today && duties.tomorrow" class="text-sm">明日 {{ dateLabel(duties.tomorrow) }}<br /><b class="text-lg">{{ duties.tomorrow.text }}</b></p>
      </div>
      <div v-if="upcoming.length" class="grid grid-cols-2 gap-3">
        <div v-for="u in upcoming" :key="u.name" class="card px-4 py-3">
          <p class="flex items-center gap-1.5 text-sm text-slate-600"><component :is="u.icon" class="size-4" />{{ u.name }}</p>
          <p class="text-lg font-bold">{{ dateLabel(u.duty) }}</p>
        </div>
      </div>
    </section>

    <template v-if="me"><MyRequestLink v-for="p in open" :key="p.id" :period="p" :staff-id="me" /></template>

    <p v-if="!loaded" class="note">読み込み中…</p>
    <template v-for="s in shifts.filter((x) => x.doc || !isPlanner)" v-else :key="s.month">
      <RouterLink v-if="s.doc" :to="`/shifts/${s.month}`" class="row-link">
        <CalendarDays class="size-5 shrink-0 text-teal-800" />
        <span class="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1"><b>{{ Number(s.month.slice(5)) }}月のシフト</b>
          <span v-if="s.changed" class="badge badge-change">自分の予定が{{ s.changed }}日変更</span>
          <span class="text-sm text-slate-600">{{ s.doc.updatedAt.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' }) }} {{ s.doc.changes?.length ? '更新' : '公開' }}</span></span>
        <ChevronRight class="size-5 shrink-0 text-slate-400" />
      </RouterLink>
      <p v-else class="row-link text-slate-600"><CalendarDays class="size-5 shrink-0" />{{ Number(s.month.slice(5)) }}月のシフト<span class="badge">未公開</span></p>
    </template>
    <PushCard v-if="session.mode === 'cloud'" />
  </div>
</template>
