<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { monthLabel } from '../../domain/calendar.ts'

/** 月の見出しと、前後の月への移動。title は読み上げだけに使う */
defineProps<{ title: string; month: string }>()
const emit = defineEmits<{ go: [months: number] }>()
</script>

<template>
  <div class="flex items-center gap-2">
    <button type="button" class="btn px-2 print:hidden" aria-label="前の月" @click="emit('go', -1)"><ChevronLeft class="size-4.5" /></button>
    <h1 class="relative text-xl font-bold whitespace-nowrap"><span class="sr-only">{{ title }} </span>{{ monthLabel(month) }}</h1>
    <button type="button" class="btn px-2 print:hidden" aria-label="次の月" @click="emit('go', 1)"><ChevronRight class="size-4.5" /></button>
  </div>
</template>
