<script setup lang="ts">
import { holidayName } from '../../domain/calendar.ts'
import { REQUEST_LABEL, type RequestType } from '../../domain/requests.ts'
import type { Day } from '../../domain/types.ts'
import MonthCalendar from './MonthCalendar.vue'
import RequestMark from './RequestMark.vue'

/** 1人分の希望を、カレンダーで入れる */
defineProps<{ days: Day[]; requests: Record<string, RequestType>; editable: boolean; /** 読み上げで、だれの希望かを伝える */ name?: string; /** 日ごとの、休み希望の人数 */ offs?: number[] }>()
const emit = defineEmits<{ tap: [day: number] }>()
const COLOR = { off: 'bg-rose-100 border-rose-400', offWish: 'bg-amber-100 border-amber-400', workWish: 'bg-teal-100 border-teal-500', noNight: 'bg-indigo-100 border-indigo-400' }
</script>

<template>
  <MonthCalendar v-slot="{ day, index, tone }" :days="days">
    <button type="button" :disabled="!editable" class="relative flex h-14 flex-col items-center gap-0.5 rounded border py-1"
      :class="[requests[index + 1] ? COLOR[requests[index + 1]!] : 'border-slate-200 bg-white', { 'cursor-pointer': editable }]"
      :aria-label="`${name ? `${name} ` : ''}${index + 1}日: ${requests[index + 1] ? REQUEST_LABEL[requests[index + 1]!] : 'なし'}${offs?.[index] ? `（休み希望 ${offs[index]}名）` : ''}`" @click="emit('tap', index + 1)">
      <span class="text-sm" :class="tone" :title="holidayName(day.date)">{{ index + 1 }}</span>
      <RequestMark v-if="requests[index + 1]" :type="requests[index + 1]!" class="font-bold leading-none" />
      <span v-if="offs?.[index]" class="absolute bottom-0 right-0.5 text-[10px] text-slate-600">休{{ offs[index] }}</span>
    </button>
  </MonthCalendar>
</template>
