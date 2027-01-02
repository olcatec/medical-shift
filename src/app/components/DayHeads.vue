<script setup lang="ts">
import { holidayName, weekday } from '../../domain/calendar.ts'
import type { Day } from '../../domain/types.ts'

/** 横に日付が並ぶ表の見出し。下へ送っても残る */
defineProps<{ days: Day[]; /** 強調する日（0始まり） */ focus?: Set<number | null> }>()
</script>

<template>
  <th v-for="(d, i) in days" :key="d.date" class="head-cell min-w-7.5 border border-slate-300 font-normal" :title="holidayName(d.date)"
    :class="focus?.has(i) ? 'bg-red-700 font-bold text-white print:bg-white print:font-normal print:text-slate-900' : d.kind === 'weekday' ? 'bg-white' : 'bg-slate-200'">
    {{ i + 1 }}<br />{{ weekday(d.date) }}</th>
</template>
