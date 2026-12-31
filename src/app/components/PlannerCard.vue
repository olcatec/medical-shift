<script setup lang="ts">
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
const rest = computed(() => !waiting.value.length ? '全員分がそろいました'
  : `${local ? '未入力' : '未提出'} ${waiting.value.length}名${waiting.value.length <= 5 ? `（${waiting.value.map((s) => s.name).join('、')}）` : ''}`)
const requestState = computed(() => local ? rest.value : !deadline.value ? 'まだ募集していません'
  : `${isOpen.value ? '募集中' : '締め切りました'}（締切 ${deadline.value.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' })}）。${rest.value}`)
const shiftState = computed(() => props.next ? `${props.next.version ? `第${props.next.version}版を` : ''}公開中` : draft.value ? '下書きがあります。まだ公開していません' : 'まだ作っていません')
/** 次にすること */
const collecting = computed(() => !props.next && !draft.value && (local ? waiting.value.length > 0 : !deadline.value || isOpen.value))
</script>

<template>
  <section class="card" :aria-label="`${monthLabel(target)}のシフトの進み具合`">
    <h2 class="mb-2 font-bold">{{ monthLabel(target) }}のシフト</h2>
    <p v-if="loadError" class="error" role="alert">{{ loadError }}</p>
    <p v-else-if="!loaded" class="note">読み込み中…</p>
    <template v-else>
      <dl class="mb-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1"><dt>休暇希望</dt><dd>{{ requestState }}</dd><dt>シフト表</dt><dd>{{ shiftState }}</dd></dl>
      <div class="flex flex-wrap gap-2">
        <RouterLink to="/requests" :class="collecting ? 'btn-primary' : 'btn'">休暇希望を開く</RouterLink>
        <RouterLink :to="`/schedule/${target}`" :class="collecting ? 'btn' : 'btn-primary'">{{ next || draft ? 'シフト表を開く' : 'シフトを作る' }}</RouterLink>
        <RouterLink v-if="current" :to="`/schedule/${month}`" class="btn">今月（{{ monthLabel(month) }}）を直す</RouterLink>
      </div>
    </template>
  </section>
</template>
