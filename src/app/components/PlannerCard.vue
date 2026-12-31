<script setup lang="ts">
import { CalendarCheck2, ChevronRight, SquarePen } from '@lucide/vue'
import { computed } from 'vue'
import type { ScheduleDoc } from '../../data/schema.ts'
import { addMonths, monthLabel } from '../../domain/calendar.ts'
import { session } from '../session.ts'
import { useData } from '../useData.ts'

/** 来月のシフトが、いまどの段階にあるか */
const props = defineProps<{ /** 今月 */ month: string; now: Date; current: ScheduleDoc | null | undefined; next: ScheduleDoc | null | undefined }>()
const local = session.mode === 'local'
const target = computed(() => addMonths(props.month, 1))
const { collection, document: watchDocument, loadError } = useData()
const staff = collection('staff')
const requests = collection('requests', () => ({ month: target.value }))
const period = watchDocument('periods', target)
const draft = watchDocument('drafts', target)
const loaded = computed(() => [staff.value, requests.value, period.value, draft.value, props.next].every((x) => x !== undefined))

const waiting = computed(() => {
  const done = new Set(requests.value?.map((r) => r.staffId))
  return (staff.value ?? []).filter((s) => s.active && !done.has(s.id))
})
const deadline = computed(() => period.value?.deadline ?? null)
const isOpen = computed(() => !!deadline.value && deadline.value > props.now)
const requestState = computed(() => local ? null : !deadline.value ? { label: '未募集', style: '' } : isOpen.value ? { label: '募集中', style: 'badge-ok' } : { label: '締切済み', style: '' })
const rest = computed(() => !waiting.value.length ? '全員分がそろいました'
  : `${local ? '未入力' : '未提出'} ${waiting.value.length}名${waiting.value.length <= 5 ? `（${waiting.value.map((s) => s.name).join('、')}）` : ''}`)
const shiftState = computed(() => props.next ? { label: `${props.next.version ? `第${props.next.version}版 ` : ''}公開中`, style: 'badge-ok' } : draft.value ? { label: '下書き', style: 'badge-warn' } : { label: '未作成', style: '' })
/** 次にすること */
const collecting = computed(() => !props.next && !draft.value && (local ? waiting.value.length > 0 : !deadline.value || isOpen.value))
</script>

<template>
  <section class="flex flex-col gap-3" :aria-label="`${monthLabel(target)}のシフトの進み具合`">
    <p v-if="loadError" class="error" role="alert">{{ loadError }}</p>
    <p v-else-if="!loaded" class="note">読み込み中…</p>
    <template v-else>
      <RouterLink to="/requests" class="row-link" :class="{ 'row-link-next': collecting }">
        <CalendarCheck2 class="size-5 shrink-0 text-teal-800" />
        <span class="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1"><b>{{ Number(target.slice(5)) }}月の休暇希望</b>
          <span v-if="requestState" class="badge" :class="requestState.style">{{ requestState.label }}</span>
          <span v-if="local || deadline" class="text-sm text-slate-600"><template v-if="deadline && isOpen">{{ deadline.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short' }) }}まで・</template>{{ rest }}</span></span>
        <ChevronRight class="size-5 shrink-0 text-slate-400" />
      </RouterLink>
      <RouterLink :to="`/schedule/${target}`" class="row-link" :class="{ 'row-link-next': !collecting && !next }">
        <SquarePen class="size-5 shrink-0 text-teal-800" />
        <span class="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1"><b>{{ Number(target.slice(5)) }}月のシフトを{{ next || draft ? '直す' : '作る' }}</b><span class="badge" :class="shiftState.style">{{ shiftState.label }}</span></span>
        <ChevronRight class="size-5 shrink-0 text-slate-400" />
      </RouterLink>
      <RouterLink v-if="current" :to="`/schedule/${month}`" class="row-link"><SquarePen class="size-5 shrink-0 text-teal-800" /><b class="flex-1">{{ Number(month.slice(5)) }}月のシフトを直す</b><ChevronRight class="size-5 shrink-0 text-slate-400" /></RouterLink>
    </template>
  </section>
</template>
