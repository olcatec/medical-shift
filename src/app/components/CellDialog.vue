<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { LEVEL_LABEL } from '../../domain/setup.ts'
import type { Cell, Day, Problem, Staff } from '../../domain/types.ts'

const props = defineProps<{ problem: Problem; staff: Staff; day: Day; cell: Cell; locked: boolean; busy: boolean }>()
const emit = defineEmits<{ save: [cell: Cell, locked: boolean]; close: [] }>()

const dialog = useTemplateRef('dialog')
onMounted(() => dialog.value!.showModal())
const sectionId = ref(props.cell.sectionId)
const night = ref(props.cell.night)
const onCall = ref(props.cell.onCall)
const locked = ref(props.locked)
const dayAndNight = computed(() => props.problem.night.includesDay && props.day.kind === 'weekday')
const callSections = computed(() => props.problem.sections.filter((k) => (k.onCall?.need[props.day.kind] ?? 0) > 0 || k.id === onCall.value))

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
const save = () => emit('save', { sectionId: sectionId.value, night: night.value, after: false, onCall: onCall.value }, locked.value)
</script>

<template>
  <dialog ref="dialog" class="m-auto w-full max-w-md rounded-lg p-4 backdrop:bg-black/30" aria-labelledby="cell-title" @close="emit('close')">
    <h2 id="cell-title" class="mb-3 font-bold">{{ staff.name }}　{{ Number(day.date.slice(5, 7)) }}月{{ Number(day.date.slice(8)) }}日</h2>
    <p v-if="cell.after" class="mb-4">前日の当直明けです。変更するには、前日の当直を外してください。</p>
    <form v-else class="flex flex-col gap-4" @submit.prevent="save">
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
      <div class="flex gap-2"><button class="btn-primary" :disabled="needsSection || busy">決定</button><button type="button" class="btn" @click="emit('close')">やめる</button></div>
    </form>
    <button v-if="cell.after" class="btn" @click="emit('close')">閉じる</button>
  </dialog>
</template>
