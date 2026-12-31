<script setup lang="ts">
import { Lock } from '@lucide/vue'
import { computed, useTemplateRef } from 'vue'
import { dayOfWeek, holidaysOf, WEEKDAYS } from '../../domain/calendar.ts'
import { isOff } from '../../domain/check.ts'
import { cellLabel, shortNames } from '../../domain/label.ts'
import { REQUEST_LABEL, REQUEST_MARK, type RequestType } from '../../domain/requests.ts'
import type { Cell, Day } from '../../domain/types.ts'

type Focus = { day: number | null; staffIds: string[] }
const props = defineProps<{
  days: Day[]
  staff: { id: string; name: string }[]
  sections: { id: string; name: string }[]
  rows: Record<string, Cell[]>
  /** 自分の行 */
  mine?: string | null
  editable?: boolean
  locks?: Record<string, number[]>
  requests?: Record<string, Record<string, RequestType>>
  /** 変わった日（0始まり）。スタッフIDごと */
  changed?: Record<string, number[]>
  /** 強調する所。スタッフがなければその日の見出し、日がなければその人の行 */
  focus?: Focus[]
}>()
const emit = defineEmits<{ cell: [staffId: string, day: number] }>()

const short = computed(() => shortNames(props.sections))
const PALETTE = ['bg-sky-100', 'bg-emerald-100', 'bg-rose-100', 'bg-amber-100', 'bg-violet-100', 'bg-lime-100', 'bg-cyan-100', 'bg-orange-100']
const colors = computed(() => Object.fromEntries(props.sections.map((k, i) => [k.id, PALETTE[i % PALETTE.length]])))
const color = (c: Cell) => c.night ? 'bg-indigo-300' : c.after ? 'bg-indigo-100' : c.sectionId ? colors.value[c.sectionId] ?? '' : 'text-slate-400'
const count = (id: string, f: (c: Cell) => boolean) => (props.rows[id] ?? []).filter(f).length
const focusDays = computed(() => new Set(props.focus?.filter((f) => f.staffIds.length === 0).map((f) => f.day)))
const focusCells = computed(() => new Set(props.focus?.flatMap((f) => f.staffIds.map((id) => `${id}:${f.day ?? ''}`))))
const focused = (id: string, d: number) => focusCells.value.has(`${id}:${d}`) || focusCells.value.has(`${id}:`)
const describe = (name: string, id: string, d: number) => {
  const c = props.rows[id]?.[d], q = props.requests?.[id]?.[d + 1]
  return `${name} ${d + 1}日: ${c ? cellLabel(c, short.value) : ''}${props.locks?.[id]?.includes(d) ? ' 固定' : ''}${q ? ` 希望: ${REQUEST_LABEL[q]}` : ''}`
}
const frame = useTemplateRef('frame')
/** その欄が見える位置まで動かす */
function reveal(f: Focus) {
  const box = frame.value
  if (!box) return
  const row = Math.max(0, props.staff.findIndex((s) => f.staffIds.includes(s.id))), body = box.querySelector('tbody')!
  const cell = body.rows[row]!.cells[(f.day ?? 0) + 1]!, name = body.rows[row]!.cells[0]!
  box.scrollIntoView({ block: 'nearest' })
  const at = cell.getBoundingClientRect(), view = box.getBoundingClientRect(), left = name.offsetWidth
  box.scrollBy({
    left: at.left - view.left - left - (view.width - left - at.width) / 2,
    top: f.staffIds.length ? at.top - view.top - (view.height - at.height) / 2 : 0, behavior: 'smooth' })
}
defineExpose({ reveal })
const holiday = (date: string) => holidaysOf(Number(date.slice(0, 4))).get(date)
</script>

<template>
  <div ref="frame" class="overflow-auto print:max-h-none print:overflow-visible" :class="{ 'max-h-[70vh]': editable }">
    <table class="schedule border-collapse text-xs">
      <thead>
        <tr>
          <th class="sticky left-0 top-0 z-30 bg-white"></th>
          <th v-for="(d, i) in days" :key="d.date" class="sticky top-0 z-20 min-w-7.5 border border-slate-300 font-normal" :class="focusDays.has(i) ? 'bg-red-700 font-bold text-white print:bg-white print:font-normal print:text-slate-900' : d.kind === 'weekday' ? 'bg-white' : 'bg-slate-200'" :title="holiday(d.date)">
            {{ i + 1 }}<br />{{ WEEKDAYS[dayOfWeek(d.date)] }}</th>
          <th v-for="t in ['休', '当直', 'オン\nコール']" :key="t" class="sticky top-0 z-20 whitespace-pre bg-white px-0.5 font-normal">{{ t }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="s in staff" :key="s.id" :class="{ 'outline-2 outline-teal-600': s.id === mine }">
          <th class="sticky left-0 z-10 whitespace-nowrap bg-white pr-2 text-left font-medium">{{ s.name }}</th>
          <td v-for="(d, i) in days" :key="d.date" class="h-8 border border-slate-300 p-0 text-center"
            :class="[rows[s.id]?.[i] ? color(rows[s.id]![i]!) : '', { 'outline-2 -outline-offset-2 outline-red-600 print:outline-0': focused(s.id, i) }]">
            <component :is="editable ? 'button' : 'div'" class="relative flex size-full items-center justify-center whitespace-nowrap px-0.5" :class="{ 'cursor-pointer': editable }"
              :type="editable ? 'button' : undefined" :aria-label="editable ? describe(s.name, s.id, i) : undefined" @click="editable && emit('cell', s.id, i)">
              {{ rows[s.id]?.[i] ? cellLabel(rows[s.id]![i]!, short) : '' }}
              <span v-if="requests?.[s.id]?.[i + 1]" class="absolute right-0 top-0 text-[9px] leading-none text-red-700 print:hidden">{{ REQUEST_MARK[requests[s.id]![i + 1]!] }}</span>
              <span v-if="changed?.[s.id]?.includes(i)" class="absolute right-0 top-0 rounded-bl bg-orange-600 px-px text-[9px] leading-none text-white print:hidden">変</span>
              <Lock v-if="locks?.[s.id]?.includes(i)" class="absolute bottom-px left-px size-2.5 text-slate-700 print:hidden" stroke-width="3" />
            </component>
          </td>
          <td class="px-0.5 text-center">{{ count(s.id, isOff) }}</td><td class="px-0.5 text-center">{{ count(s.id, (c) => c.night) }}</td>
          <td class="px-0.5 text-center">{{ count(s.id, (c) => c.onCall !== null) }}</td>
        </tr>
      </tbody>
      <slot name="footer" />
    </table>
  </div>
  <p class="mt-2 text-xs text-slate-600"><span v-for="k in sections" :key="k.id" class="mr-3 inline-block"><span class="rounded px-1 text-slate-900" :class="colors[k.id]">{{ short[k.id] }}</span> {{ k.name }}</span>当: 当直　明: 当直明け　休: 休み　*: オンコール</p>
</template>
