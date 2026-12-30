<script setup lang="ts">
import { monthLabel } from '../../domain/calendar.ts'
import { toCsv } from '../../domain/label.ts'
import type { Cell, Day } from '../../domain/types.ts'
import { desktop } from '../desktop.ts'
import { session } from '../session.ts'
import { useTask } from '../useTask.ts'

const props = defineProps<{
  month: string; days: Day[]; staff: { id: string; name: string }[]; sections: { id: string; name: string }[]; rows: Record<string, Cell[]>
}>()
const { busy, error, run } = useTask()
const title = () => `${session.current?.facility.name ?? ''} ${monthLabel(props.month)} シフト`.trim()

function csv() {
  const text = toCsv(title(), props.days.map((d) => d.date), props.staff, props.rows, props.sections)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  a.download = `${title()}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
const print = () => window.print()
const pdf = () => run(() => desktop!.savePdf(title()))
</script>

<template>
  <button class="btn" @click="csv">CSV</button>
  <button class="btn" @click="print">印刷</button>
  <button v-if="desktop" class="btn" :disabled="busy" @click="pdf">PDF</button>
  <span v-if="error" class="error" role="alert">{{ error }}</span>
</template>
