<script setup lang="ts">
import { computed } from 'vue'
import { dayOfWeek } from '../../domain/calendar.ts'
import type { Day } from '../../domain/types.ts'

/** 月曜から始まる1か月のカレンダー。1日分の中身は、使う側が置く */
const props = defineProps<{ days: Day[] }>()
defineSlots<{ default(x: { day: Day; /** 0始まり */ index: number; /** 日付の文字の色 */ tone: string }): unknown }>()
const blanks = computed(() => (dayOfWeek(props.days[0]!.date) + 6) % 7)
const TONE = { weekday: '', saturday: 'text-blue-700', sunday: 'text-red-700', holiday: 'text-red-700' }
</script>

<template>
  <div class="grid grid-cols-7 gap-1 text-center">
    <span v-for="w in ['月', '火', '水', '木', '金', '土', '日']" :key="w" class="text-sm text-slate-600">{{ w }}</span>
    <span v-for="n in blanks" :key="`b${n}`"></span>
    <slot v-for="(day, index) in days" :key="day.date" :day="day" :index="index" :tone="TONE[day.kind]" />
  </div>
</template>
