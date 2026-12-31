<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { addMonths, dayOfWeek, monthLabel, thisMonth, WEEKDAYS } from '../../domain/calendar.ts'
import { dutiesOf, type Duty } from '../../domain/duties.ts'
import { netChanges } from '../../domain/versions.ts'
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
const dateLabel = ({ day }: Duty) => `${Number(day.date.slice(5, 7))}月${Number(day.date.slice(8))}日（${WEEKDAYS[dayOfWeek(day.date)]}）`
const upcoming = computed(() => [{ name: '次の当直', duty: duties.value?.night }, { name: '次のオンコール', duty: duties.value?.onCall }]
  .flatMap(({ name, duty }) => (duty ? [{ name, duty }] : [])))
const shifts = computed(() => [{ month: month.value, doc: thisShift.value }, { month: next.value, doc: nextShift.value }].map(({ month, doc }) => ({
  month, doc, changed: me && doc?.changes ? netChanges(doc.changes, me).filter((c) => `${month}-${String(c.day).padStart(2, '0')}` >= today.value).length : 0 })))
</script>

<template>
  <h1 class="title">{{ session.current?.facility.name || 'シフト作成' }}</h1>
  <p v-if="loadError" class="error" role="alert">{{ loadError }}</p>
  <p v-if="settings === undefined || !periods" class="note">読み込み中…</p>
  <div v-else class="flex flex-col gap-4">
    <section v-if="isPlanner && !ready" class="card">
      <p class="mb-3">{{ settings ? '初期設定の途中です。続きから再開できます。' : 'まず、いくつかの質問に答えて初期設定をしましょう。' }}</p>
      <RouterLink to="/setup" class="btn-primary">{{ settings ? '続きから始める' : '初期設定を始める' }}</RouterLink>
      <RouterLink v-if="!settings" to="/demo" class="btn ml-2">先にデモを試す</RouterLink>
    </section>
    <section v-else-if="isPlanner" class="card">
      <p class="mb-3">{{ monthLabel(next) }}の休暇希望を{{ session.mode === 'local' ? '入力' : '集め' }}ましょう。そろったら、シフトを自動作成できます。</p>
      <RouterLink to="/requests" class="btn-primary mr-2">休暇希望を開く</RouterLink>
      <RouterLink :to="`/schedule/${next}`" class="btn">シフトを作る</RouterLink>
    </section>
    <section v-if="me && duties" class="card" aria-label="自分の勤務">
      <h2 class="mb-2 font-bold">自分の勤務</h2>
      <p v-if="!duties.today" class="note">{{ thisShift ? '今月のシフトに、あなたの予定はありません。' : '今月のシフトは、まだ公開されていません。' }}</p>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <template v-if="duties.today"><dt>今日 {{ dateLabel(duties.today) }}</dt><dd class="text-lg font-bold">{{ duties.today.text }}</dd></template>
        <template v-if="duties.tomorrow"><dt>明日 {{ dateLabel(duties.tomorrow) }}</dt><dd class="font-medium">{{ duties.tomorrow.text }}</dd></template>
        <template v-for="u in upcoming" :key="u.name"><dt>{{ u.name }}</dt><dd class="font-medium">{{ dateLabel(u.duty) }}</dd></template>
      </dl>
    </section>
    <section v-if="session.current?.staffId" class="card">
      <h2 class="mb-2 font-bold">自分の休暇希望</h2>
      <p v-if="open.length === 0" class="note">現在、募集中の月はありません。</p>
      <RouterLink v-for="p in open" :key="p.id" :to="`/my-requests/${p.id}`" class="btn mr-2">
        {{ monthLabel(p.id) }}（{{ p.deadline!.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' }) }}まで）</RouterLink>
    </section>
    <section class="card">
      <h2 class="mb-2 font-bold">公開されたシフト</h2>
      <p v-if="!loaded" class="note">読み込み中…</p>
      <ul v-else class="flex flex-col gap-2">
        <li v-for="s in shifts" :key="s.month" class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <RouterLink v-if="s.doc" :to="`/shifts/${s.month}`" class="btn">{{ monthLabel(s.month) }}</RouterLink>
          <span v-else>{{ monthLabel(s.month) }}</span>
          <span v-if="s.doc" class="text-sm">{{ s.doc.updatedAt.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' }) }}に{{ s.doc.changes?.length ? '更新' : '公開' }}されました</span>
          <span v-else class="note">まだ公開されていません</span>
          <span v-if="s.changed" class="rounded bg-orange-600 px-1.5 text-sm text-white">あなたの予定が{{ s.changed }}日変わっています</span>
        </li>
      </ul>
    </section>
    <PushCard v-if="session.mode === 'cloud'" />
  </div>
</template>
