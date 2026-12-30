<script setup lang="ts">
import { computed } from 'vue'
import { addMonths, monthLabel, thisMonth } from '../../domain/calendar.ts'
import { isPlanner, session } from '../session.ts'
import { useData } from '../useData.ts'

const { collection, document: watchDocument, loadError } = useData()
const settings = watchDocument('settings', 'main')
const periods = collection('periods')
const next = addMonths(thisMonth(), 1)
const ready = computed(() => settings.value?.setupStep === null)
const open = computed(() => (periods.value ?? []).filter((p) => p.deadline && p.deadline > new Date()))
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
    <section v-if="session.current?.staffId" class="card">
      <h2 class="mb-2 font-bold">自分の休暇希望</h2>
      <p v-if="open.length === 0" class="note">現在、募集中の月はありません。</p>
      <RouterLink v-for="p in open" :key="p.id" :to="`/my-requests/${p.id}`" class="btn mr-2">
        {{ monthLabel(p.id) }}（{{ p.deadline!.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' }) }}まで）</RouterLink>
    </section>
    <section class="card">
      <h2 class="mb-2 font-bold">公開されたシフト</h2>
      <RouterLink :to="`/shifts/${thisMonth()}`" class="btn mr-2">今月</RouterLink>
      <RouterLink :to="`/shifts/${next}`" class="btn">来月</RouterLink>
    </section>
  </div>
</template>
