<script setup lang="ts">
import { Clock, Send } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { RequestDoc } from '../../data/schema.ts'
import { addMonths, dayOfWeek, daysOfMonth, holidaysOf, monthLabel, thisMonth } from '../../domain/calendar.ts'
import { countRequests, REQUEST_LABEL, REQUEST_MARK, toggleNoNight, toggleRequest, type RequestType } from '../../domain/requests.ts'
import HelpTip from '../components/HelpTip.vue'
import RequestPicker from '../components/RequestPicker.vue'
import { session } from '../session.ts'
import { useData } from '../useData.ts'
import { useTask } from '../useTask.ts'

const props = defineProps<{ month?: string }>()
const { store, collection, document: watchDocument, loadError } = useData()
const { busy, error, run } = useTask()
const staffId = session.current!.staffId
const periods = collection('periods')

const open = computed(() => (periods.value ?? []).filter((p) => p.deadline && p.deadline > new Date()).map((p) => p.id))
const month = computed(() => /^\d{4}-(0[1-9]|1[0-2])$/.test(props.month ?? '') ? props.month! : open.value[0] ?? addMonths(thisMonth(), 1))
const period = computed(() => periods.value?.find((p) => p.id === month.value))
const editable = computed(() => open.value.includes(month.value))
const saved = watchDocument('requests', () => `${month.value}_${staffId}`)

const type = ref<RequestType>('off')
const days = ref<RequestDoc['days']>({})
const text = (d: RequestDoc['days']) => JSON.stringify(Object.entries(d).sort())
let base = text({})
const dirty = computed(() => saved.value !== undefined && text(days.value) !== text(saved.value?.days ?? {}))
watch(saved, (v, before) => {
  if (v === undefined) return
  // 入力の途中で届いた変更では上書きしない
  if (before === undefined || text(days.value) === base) days.value = { ...v?.days }
  base = text(v?.days ?? {})
}, { immediate: true })
const confirmLeave = () => !dirty.value || confirm('まだ提出していない変更があります。移動しますか？')
onBeforeRouteLeave(confirmLeave)
onBeforeRouteUpdate(confirmLeave)

const calendar = computed(() => daysOfMonth(month.value))
const blanks = computed(() => (dayOfWeek(calendar.value[0]!.date) + 6) % 7)
const holiday = (date: string) => holidaysOf(Number(date.slice(0, 4))).get(date)
const COLOR = { off: 'bg-rose-100 border-rose-400', offWish: 'bg-amber-100 border-amber-400', workWish: 'bg-teal-100 border-teal-500', noNight: 'bg-indigo-100 border-indigo-400' }
const full = computed(() => calendar.value.every((_, i) => days.value[i + 1]))
const exempt = computed(() => countRequests(days.value, 'noNight') > 0)
const submit = () => run(() => store.commit([{ type: 'set', collection: 'requests', id: `${month.value}_${staffId}`,
  data: { month: month.value, staffId: staffId!, days: days.value } }]))
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
    <h1 class="text-xl font-bold">{{ monthLabel(month) }}の希望</h1>
    <span v-if="editable" class="badge badge-warn"><Clock class="size-3.5" />{{ period!.deadline!.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short' }) }}まで</span>
    <span v-else-if="staffId && periods" class="badge">{{ period?.deadline ? '締め切りました' : 'まだ募集していません' }}</span>
  </div>
  <p v-if="!staffId">あなたはシフトに入るスタッフとして登録されていません。管理者に確認してください。</p>
  <p v-else-if="loadError" class="error" role="alert">{{ loadError }}</p>
  <p v-else-if="!periods || saved === undefined" class="note">読み込み中…</p>
  <section v-else class="card max-w-lg">
    <nav v-if="open.length > 1" class="mb-3 flex gap-2">
      <RouterLink v-for="m in open" :key="m" :to="`/my-requests/${m}`" class="btn" :class="{ 'font-bold': m === month }">{{ monthLabel(m) }}</RouterLink>
    </nav>
    <p v-if="editable" class="note mb-2 flex items-center">種類を選んで、日付を押す
      <HelpTip about="希望の入れ方">もう一度押すと消えます。理由の入力は不要です。休み希望（×と△）の前日には、当直もオンコールも入りません。「免」の日も、日勤には入ります。人が足りない日は、当直などをお願いすることがあります。</HelpTip></p>
    <p v-else-if="period?.deadline" class="note mb-2">変更は管理者に相談してください。</p>

    <RequestPicker v-if="editable" v-model="type" class="mb-3" :counts="(k) => countRequests(days, k)" />
    <div class="grid grid-cols-7 gap-1 text-center">
      <span v-for="w in ['月', '火', '水', '木', '金', '土', '日']" :key="w" class="text-sm text-slate-600">{{ w }}</span>
      <span v-for="n in blanks" :key="`b${n}`"></span>
      <button v-for="(d, i) in calendar" :key="d.date" type="button" :disabled="!editable" class="flex h-14 flex-col items-center rounded border py-1"
        :class="[days[i + 1] ? COLOR[days[i + 1]!] : 'border-slate-200 bg-white', { 'cursor-pointer': editable }]"
        :aria-label="`${i + 1}日: ${days[i + 1] ? REQUEST_LABEL[days[i + 1]!] : 'なし'}`" @click="days = toggleRequest(days, i + 1, type)">
        <span class="text-sm" :class="{ 'text-red-700': d.kind === 'sunday' || d.kind === 'holiday', 'text-blue-700': d.kind === 'saturday' }" :title="holiday(d.date)">{{ i + 1 }}</span>
        <span class="font-bold">{{ days[i + 1] ? REQUEST_MARK[days[i + 1]!] : '' }}</span>
      </button>
    </div>
    <p v-if="!editable" class="mt-3 flex flex-wrap gap-x-4 text-sm">
      <span v-for="(l, k) in REQUEST_LABEL" :key="k">{{ REQUEST_MARK[k] }} {{ l }} {{ countRequests(days, k) }}日</span>
    </p>
    <button v-if="editable && (!full || exempt)" type="button" class="btn mt-3" @click="days = toggleNoNight(days, calendar.length)">{{ full ? '「免」をすべて外す' : '空いている日をすべて「免」にする' }}</button>
    <p v-if="error" class="error mt-2" role="alert">{{ error }}</p>
    <div v-if="editable" class="mt-3 flex items-center gap-3 bg-white max-md:sticky max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:-mx-4 max-md:-mb-4 max-md:rounded-b-lg max-md:border-t max-md:border-slate-200 max-md:px-4 max-md:py-3">
      <button class="btn-primary" :disabled="busy || (!dirty && saved !== null)" @click="submit"><Send class="size-4" />{{ saved ? '変更を提出' : '提出' }}</button>
      <span class="note" role="status">{{ session.pending ? '送信中です…' : dirty ? '未提出の変更があります' : saved ? '提出済みです' : '希望がない場合も提出してください' }}</span>
    </div>
  </section>
</template>
