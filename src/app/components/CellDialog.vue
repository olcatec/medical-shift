<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { isOff, type Issue } from '../../domain/check.ts'
import { impactOf, swapCandidates, withCell } from '../../domain/edit.ts'
import { cellText, describeIssue, groupIssues } from '../../domain/label.ts'
import { REQUEST_LABEL, REQUEST_MARK, wantsOff } from '../../domain/requests.ts'
import { LEVEL_LABEL } from '../../domain/setup.ts'
import type { Cell, Plan, Problem, Staff } from '../../domain/types.ts'

const props = defineProps<{ problem: Problem; plan: Plan; staff: Staff; /** 0始まり */ day: number; locked: boolean; busy: boolean }>()
const emit = defineEmits<{ save: [cell: Cell, locked: boolean]; swap: [staffId: string]; close: [] }>()

const dialog = useTemplateRef('dialog')
onMounted(() => dialog.value!.showModal())
const date = computed(() => props.problem.days[props.day]!)
const cell = props.plan[props.problem.staff.findIndex((s) => s.id === props.staff.id)]![props.day]!
const sectionId = ref(cell.sectionId)
const night = ref(cell.night)
const onCall = ref(cell.onCall)
const locked = ref(props.locked)
const dayAndNight = computed(() => props.problem.night.includesDay && date.value.kind === 'weekday')
const callSections = computed(() => props.problem.sections.filter((k) => (k.onCall?.need[date.value.kind] ?? 0) > 0 || k.id === onCall.value))

// 本人の希望
const requestOn = (day: number) => props.problem.requests.find((r) => r.staffId === props.staff.id && r.day === day)?.type
const request = computed(() => requestOn(props.day))
const offTomorrow = computed(() => {
  const next = requestOn(props.day + 1)
  return next ? wantsOff(next) : props.day === props.problem.days.length - 1 && !!props.problem.nextOff?.includes(props.staff.id)
})

// 手で直した予定は、再作成しても変わらないように固定する
function pickSection(id: string | null) {
  sectionId.value = id
  if (night.value && (id === null) === dayAndNight.value) night.value = false
  locked.value = true
}
function toggleNight(on: boolean) {
  night.value = on
  if (on) { onCall.value = null; if (!dayAndNight.value) sectionId.value = null }
  locked.value = true
}
const needsSection = computed(() => night.value && dayAndNight.value && sectionId.value === null)
const edited = computed((): Cell => ({ sectionId: sectionId.value, night: night.value, after: false, onCall: onCall.value }))
const save = () => emit('save', edited.value, locked.value)

// 変えたときの影響
const touched = computed(() => sectionId.value !== cell.sectionId || night.value !== cell.night || onCall.value !== cell.onCall)
const impact = computed(() => (touched.value && !needsSection.value
  ? impactOf(props.problem, props.plan, withCell(props.problem, props.plan, props.staff.id, props.day, edited.value)) : null))
const text = (i: Issue) => `${i.day === null ? '' : i.code === 'section-switch' ? `${i.day + 1}日の週 ` : `${i.day + 1}日 `}${describeIssue(i, props.problem)}`

// 入れ替え
const candidates = computed(() => (cell.after ? [] : swapCandidates(props.problem, props.plan, props.staff.id, props.day)))
const all = ref(false)
const now = (c: Cell) => cellText(c, props.problem.sections).join('・')
</script>

<template>
  <dialog ref="dialog" class="m-auto w-full max-w-md rounded-lg p-4 backdrop:bg-black/30" aria-labelledby="cell-title" @close="emit('close')">
    <h2 id="cell-title" class="mb-2 font-bold">{{ staff.name }}　{{ Number(date.date.slice(5, 7)) }}月{{ day + 1 }}日</h2>
    <p class="mb-3 text-sm">本人の希望: {{ request ? `${REQUEST_MARK[request]} ${REQUEST_LABEL[request]}` : 'なし' }}<template v-if="offTomorrow">。翌日が休み希望なので、当直とオンコールには入れません</template></p>
    <p v-if="cell.after" class="mb-4">前日の当直明けです。変更するには、前日の当直を外してください。</p>
    <template v-else>
      <form class="flex flex-col gap-4" @submit.prevent="save">
        <fieldset class="flex flex-wrap gap-2"><legend class="mb-1 text-sm text-slate-600">日中</legend>
          <button type="button" class="btn" :class="{ 'border-teal-700 bg-teal-50 font-bold': sectionId === null }" :aria-pressed="sectionId === null" @click="pickSection(null)">勤務なし</button>
          <button v-for="k in problem.sections" :key="k.id" type="button" class="btn" :class="{ 'border-teal-700 bg-teal-50 font-bold': sectionId === k.id }" :aria-pressed="sectionId === k.id"
            @click="pickSection(k.id)">{{ k.name }}<span class="ml-1 text-xs text-slate-500">{{ LEVEL_LABEL[staff.skills[k.id] ?? 0] }}</span></button>
        </fieldset>
        <label v-if="problem.night.need > 0" class="flex items-center gap-2"><input type="checkbox" class="size-5" :checked="night" @change="toggleNight(($event.target as HTMLInputElement).checked)" />当直</label>
        <label v-if="callSections.length" class="flex items-center gap-2">オンコール
          <select v-model="onCall" class="input" :disabled="night" @change="locked = true"><option :value="null">なし</option><option v-for="k in callSections" :key="k.id" :value="k.id">{{ k.name }}</option></select></label>
        <label class="flex items-center gap-2"><input v-model="locked" type="checkbox" class="size-5" />固定する（再作成しても変えない）</label>
        <p v-if="needsSection" class="error">平日の当直は、日中の部門も選んでください</p>
        <div v-if="impact" class="rounded bg-slate-50 p-2 text-sm" role="status" aria-label="変えたときの影響">
          <p v-if="!impact.worse.length">不足や違反は増えません。</p>
          <template v-else><p class="font-bold">この変更で増える点</p>
            <ul class="list-disc pl-5"><li v-for="i in groupIssues(impact.worse)" :key="text(i)" :class="{ 'font-bold text-red-700': i.severity === 'error' }">{{ i.severity === 'error' ? '違反: ' : '' }}{{ text(i) }}</li></ul></template>
          <template v-if="impact.better.length"><p class="mt-1 font-bold">減る点</p>
            <ul class="list-disc pl-5"><li v-for="b in impact.better" :key="text(b.issue)">{{ text(b.issue) }}{{ b.left ? `（残り${b.left}）` : '' }}</li></ul></template>
        </div>
        <div class="flex gap-2"><button class="btn-primary" :disabled="needsSection || busy">決定</button><button type="button" class="btn" @click="emit('close')">やめる</button></div>
      </form>
      <details class="mt-4 border-t border-slate-200 pt-3 text-sm" :open="!isOff(cell) || cell.onCall !== null">
        <summary class="cursor-pointer font-bold">ほかの人と入れ替える</summary>
        <p v-if="!candidates.length" class="note mt-1">違反を増やさずに入れ替えられる人はいません。</p>
        <template v-else>
          <p class="note my-1">この日の予定（{{ now(cell) }}）を交換します。違反が増えない人を、影響の少ない順に出しています。</p>
          <ul>
            <li v-for="c in all ? candidates : candidates.slice(0, 5)" :key="c.staffId" class="flex items-center gap-2 border-b border-slate-100 py-1.5">
              <div class="grow"><span class="font-medium">{{ c.name }}</span>　この日は{{ now(c.cell) }}
                <div class="text-xs text-slate-600">今月は当直{{ c.nights }}回、休み{{ c.offs }}日<template v-if="c.impact.worse.length">。増える点: {{ groupIssues(c.impact.worse).map(text).join('、') }}</template></div></div>
              <button type="button" class="btn shrink-0" :disabled="busy" :aria-label="`${c.name}と入れ替える`" @click="emit('swap', c.staffId)">入れ替える</button>
            </li>
          </ul>
          <button v-if="candidates.length > 5" type="button" class="btn mt-2" @click="all = !all">{{ all ? '一部だけ表示' : `すべて表示（${candidates.length}名）` }}</button>
        </template>
      </details>
    </template>
    <button v-if="cell.after" class="btn" @click="emit('close')">閉じる</button>
  </dialog>
</template>
