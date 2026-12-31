<script setup lang="ts">
import { CalendarHeart, Check, ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import type { PeriodDoc, WithId } from '../../data/schema.ts'
import { useData } from '../useData.ts'

/** 募集中の月と、自分が提出したか */
const props = defineProps<{ period: WithId<PeriodDoc>; staffId: string }>()
const { document: watchDocument, loadError } = useData()
const saved = watchDocument('requests', () => `${props.period.id}_${props.staffId}`)
const count = computed(() => Object.keys(saved.value?.days ?? {}).length)
</script>

<template>
  <RouterLink :to="`/my-requests/${period.id}`" class="row-link" :class="{ 'row-link-next': saved === null }">
    <CalendarHeart class="size-5 shrink-0 text-teal-800" />
    <span class="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1"><b>{{ Number(period.id.slice(5)) }}月の希望</b>
      <span v-if="loadError" class="error" role="alert">{{ loadError }}</span>
      <span v-else-if="saved" class="badge badge-ok"><Check class="size-3.5" />提出済み（{{ count ? `${count}日` : '希望なし' }}）</span>
      <span v-else-if="saved === null" class="badge badge-error">未提出</span>
      <span class="text-sm text-slate-600">{{ period.deadline!.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short' }) }}まで</span></span>
    <ChevronRight class="size-5 shrink-0 text-slate-400" />
  </RouterLink>
</template>
