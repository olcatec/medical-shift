<script setup lang="ts">
import type { RequestDoc, StaffDoc, WithId } from '../../data/schema.ts'
import { REQUEST_LABEL } from '../../domain/requests.ts'
import type { Day } from '../../domain/types.ts'
import DayHeads from './DayHeads.vue'
import RequestMark from './RequestMark.vue'

/** 全員の希望を、人と日付の表で見る */
defineProps<{ days: Day[]; staff: WithId<StaffDoc>[]; daysOf: (staffId: string) => RequestDoc['days'] | undefined; /** 日ごとの、休み希望の人数 */ offs: number[] }>()
const emit = defineEmits<{ tap: [staffId: string, day: number] }>()
</script>

<template>
  <div class="grid-frame">
    <table class="border-collapse text-sm">
      <thead>
        <tr>
          <td class="corner-cell"></td>
          <DayHeads :days="days" />
        </tr>
      </thead>
      <tbody>
        <tr v-for="s in staff" :key="s.id">
          <th class="name-cell">{{ s.name }}</th>
          <td v-for="(d, i) in days" :key="d.date" class="border border-slate-200 p-0" :class="{ 'bg-slate-100': d.kind !== 'weekday' }">
            <button type="button" class="h-8 w-full cursor-pointer" :aria-label="`${s.name} ${i + 1}日: ${daysOf(s.id)?.[i + 1] ? REQUEST_LABEL[daysOf(s.id)![i + 1]!] : 'なし'}`"
              @click="emit('tap', s.id, i + 1)"><RequestMark v-if="daysOf(s.id)?.[i + 1]" :type="daysOf(s.id)![i + 1]!" /></button>
          </td>
        </tr>
      </tbody>
      <tfoot>
        <tr>
          <th class="name-cell font-normal">休み希望の人数</th>
          <td v-for="(d, i) in days" :key="d.date" class="border border-slate-200 text-center" :class="[{ 'bg-slate-100': d.kind !== 'weekday' }, offs[i] ? 'font-bold' : 'text-slate-500']"
            :aria-label="`${i + 1}日の休み希望 ${offs[i]}名`">{{ offs[i] }}</td>
        </tr>
      </tfoot>
    </table>
  </div>
</template>
