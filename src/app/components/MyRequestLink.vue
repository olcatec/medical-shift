<script setup lang="ts">
import { computed } from 'vue'
import type { PeriodDoc, WithId } from '../../data/schema.ts'
import { monthLabel } from '../../domain/calendar.ts'
import { useData } from '../useData.ts'

/** 募集中の月と、自分が提出したか */
const props = defineProps<{ period: WithId<PeriodDoc>; staffId: string }>()
const { document: watchDocument, loadError } = useData()
const saved = watchDocument('requests', () => `${props.period.id}_${props.staffId}`)
const count = computed(() => Object.keys(saved.value?.days ?? {}).length)
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
    <RouterLink :to="`/my-requests/${period.id}`" :class="saved === null ? 'btn-primary' : 'btn'">{{ monthLabel(period.id) }}（{{ period.deadline!.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' }) }}まで）</RouterLink>
    <span v-if="loadError" class="error text-sm" role="alert">{{ loadError }}</span>
    <span v-else-if="saved" class="text-sm">提出済み（{{ count ? `${count}日` : '希望なし' }}）。締切までは直せます</span>
    <span v-else-if="saved === null" class="text-sm font-bold text-red-700">未提出</span>
  </div>
</template>
