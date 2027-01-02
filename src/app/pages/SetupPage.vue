<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { plain } from '../../data/plain.ts'
import {
  answerOf, applyPreset, defaultSettings, hasOnCall, KIND_LABEL, pathOf, PRESETS, stepAfter, withSections, type Settings, type StepId,
} from '../../domain/setup.ts'
import type { DayKind } from '../../domain/types.ts'
import { activeOf } from '../../domain/staff.ts'
import ChoiceButtons from '../components/ChoiceButtons.vue'
import DemandEditor from '../components/DemandEditor.vue'
import NightSkillsEditor from '../components/NightSkillsEditor.vue'
import OnCallEditor from '../components/OnCallEditor.vue'
import PageStatus from '../components/PageStatus.vue'
import SectionsEditor from '../components/SectionsEditor.vue'
import SkillMatrix from '../components/SkillMatrix.vue'
import StaffBulkAdd from '../components/StaffBulkAdd.vue'
import { useData } from '../useData.ts'
import { useTask } from '../useTask.ts'

const { store, collection, document: watchDocument, loadError } = useData()
const saved = watchDocument('settings', 'main')
const staff = collection('staff')
const skills = collection('skills')
const { busy, error, run } = useTask()

const draft = ref<Settings>(defaultSettings())
const step = ref<StepId | null>('facility')
const loaded = ref(false)
watch(saved, (v) => {
  if (v === undefined || loaded.value) return
  if (v) { const { id: _, ...settings } = v; draft.value = plain(settings) }
  step.value = draft.value.setupStep
  loaded.value = true
}, { immediate: true })

const active = computed(() => activeOf(staff.value))
const path = computed(() => pathOf(draft.value))
const done = computed(() => (step.value ? path.value.slice(0, path.value.indexOf(step.value)) : path.value))
const isKind = (s: StepId): s is DayKind => s in KIND_LABEL
const QUESTION: Record<StepId, string> = {
  facility: 'まず、施設のタイプを教えてください。',
  sections: '担当する部門はどれですか？',
  weekday: '平日は、各部門に何名必要ですか？',
  saturday: '土曜日はどうですか？', sunday: '日曜日はどうですか？', holiday: '祝日はどうですか？',
  night: '当直（泊まり勤務）は毎日何名ですか？',
  nightDay: '平日に当直へ入る人は、その日の日中も勤務しますか？',
  nightGap: '同じ人の次の当直は、最短で何日後ですか？',
  nightSkills: '当直の中に、特定の業務ができる人が必要ですか？',
  onCall: 'オンコール（自宅待機）はありますか？',
  consecutive: '連続勤務は何日までにしますか？',
  offCut: '人手が足りない月は、公休を1人あたり何日まで減らしてよいですか？',
  staff: 'スタッフの氏名を教えてください。',
  skills: '最後に、習熟度を教えてください。',
}
/** 答えるときにだけ添える補足 */
const HINT: Partial<Record<StepId, string>> = {
  facility: '部門と人数の目安を用意します。途中でやめても、続きから再開できます',
  weekday: '1人で業務ができる人の人数です。見習いは数えません',
  nightGap: '「3日後」なら、1日の次は4日以降になります',
  nightSkills: '不要なら0のまま進んでください',
  consecutive: '当直明けの日も1日と数えます',
  offCut: 'それでも足りない分は、人員不足としてお知らせします',
  skills: '担当しない部門はそのままで構いません',
}
const problem = computed(() => {
  if (step.value === 'sections' && draft.value.sections.length === 0) return '部門を1つ以上選んでください'
  return ''
})

const bottom = useTemplateRef('bottom')
async function show(next: StepId | null) {
  step.value = next
  await nextTick()
  bottom.value?.scrollIntoView({ behavior: 'smooth', block: 'end' })
}
// 途中からなら続きの質問を、見直しなら最初の答えから見せる
watch(bottom, (b) => { if (b && step.value) void show(step.value) })

function answer(change: (s: Settings) => Settings = (s) => s) {
  const now = step.value!
  return run(async () => {
    const next = change(plain(draft.value))
    next.setupStep = stepAfter(next, now)
    await store.commit([{ type: 'set', collection: 'settings', id: 'main', data: next }])
    draft.value = next
    void show(next.setupStep)
  })
}
function choosePreset(id: string) {
  if (draft.value.sections.length && !confirm('部門と必要人数を、選んだタイプの目安で置き換えますか？')) return
  void answer((s) => applyPreset(s, id))
}
const copyWeekday = (kind: DayKind) => answer((s) => ({
  ...s, sections: s.sections.map((k) => ({ ...k, demand: { ...k.demand, [kind]: { ...k.demand.weekday } } })) }))
const closed = (kind: DayKind) => answer((s) => ({
  ...s, sections: s.sections.map((k) => ({ ...k, demand: { ...k.demand, [kind]: { need: 0 } } })) }))
const setNight = (change: Partial<Settings['night']>) => answer((s) => ({ ...s, night: { ...s.night, ...change } }))
const options = (values: number[], label: (n: number) => string) => values.map((value) => ({ label: label(value), value }))
const PRESET_OPTIONS = Object.entries(PRESETS).map(([value, p]) => ({ label: p.label, value }))
const NIGHT_OPTIONS = options([0, 1, 2, 3, 4], (n) => (n ? `${n}名` : '当直はない'))
const NIGHT_DAY_OPTIONS = [{ label: '日勤に続けて当直に入る', value: true }, { label: '日中は勤務しない', value: false }]
const GAP_OPTIONS = options([2, 3, 4, 5, 7], (n) => `${n}日後`)
const CUT_OPTIONS = options([0, 1, 2, 3, 4], (n) => (n ? `${n}日まで` : '減らさない'))
const RUN_OPTIONS = options([4, 5, 6], (n) => `${n}日`)
const bulk = useTemplateRef<{ save: () => Promise<boolean> }>('bulk')
async function finishStaff() {
  if (!(await bulk.value!.save())) return
  await answer()
}
</script>

<template>
  <div class="mb-4 flex items-center gap-3">
    <h1 class="text-xl font-bold">初期設定</h1>
    <template v-if="loaded && step"><progress class="progress" :value="done.length + 1" :max="path.length" aria-label="進み具合"></progress><span class="note">{{ done.length + 1 }} / {{ path.length }}</span></template>
  </div>
  <PageStatus :error="loadError" :loading="!loaded || !staff || !skills" />
  <div v-if="loaded && staff && skills" class="flex flex-col gap-4" aria-live="polite">
    <p v-if="!step" class="note">直したい答えの「変更」を押すと、その質問だけをやり直せます。</p>
    <template v-for="s in done" :key="s">
      <p class="bubble-ask">{{ QUESTION[s] }}</p>
      <div class="bubble-answer">
        <span>{{ answerOf(draft, s, active.length) }}</span>
        <button class="ml-3 cursor-pointer text-sm underline" :disabled="busy" :aria-label="`「${answerOf(draft, s, active.length)}」を変更`" @click="show(s)">変更</button>
      </div>
    </template>

    <template v-if="step">
      <p class="bubble-ask">{{ QUESTION[step] }}<span v-if="HINT[step]" class="mt-1 block text-sm text-slate-600">{{ HINT[step] }}</span></p>
      <section class="card" aria-label="回答">
        <ChoiceButtons v-if="step === 'facility'" :options="PRESET_OPTIONS" :disabled="busy" @pick="choosePreset" />
        <SectionsEditor v-else-if="step === 'sections'" :model-value="draft.sections" @update:model-value="draft = withSections(draft, $event)" />

        <template v-else-if="isKind(step)">
          <div v-if="step !== 'weekday'" class="mb-3 flex flex-wrap gap-2">
            <button class="btn" :disabled="busy" @click="closed(step)">動く部門はない</button>
            <button class="btn" :disabled="busy" @click="copyWeekday(step)">平日と同じ</button>
          </div>
          <DemandEditor v-model="draft.sections" :kinds="[step]" />
        </template>

        <ChoiceButtons v-else-if="step === 'night'" :options="NIGHT_OPTIONS" :disabled="busy" @pick="(need) => setNight({ need })" />
        <ChoiceButtons v-else-if="step === 'nightDay'" :options="NIGHT_DAY_OPTIONS" :disabled="busy" @pick="(includesDay) => setNight({ includesDay })" />
        <ChoiceButtons v-else-if="step === 'nightGap'" :options="GAP_OPTIONS" :disabled="busy" @pick="(minGap) => setNight({ minGap })" />
        <NightSkillsEditor v-else-if="step === 'nightSkills'" v-model="draft.night" :sections="draft.sections" />
        <template v-else-if="step === 'onCall'">
          <button class="btn mb-3" :disabled="busy" @click="answer((s) => ({ ...s, sections: s.sections.map(({ onCall: _, ...k }) => k) }))">オンコールはない</button>
          <OnCallEditor v-model="draft.sections" />
        </template>
        <ChoiceButtons v-else-if="step === 'offCut'" :options="CUT_OPTIONS" :disabled="busy" @pick="(maxOffCut) => answer((s) => ({ ...s, maxOffCut }))" />
        <ChoiceButtons v-else-if="step === 'consecutive'" :options="RUN_OPTIONS" :disabled="busy" @pick="(maxConsecutive) => answer((s) => ({ ...s, maxConsecutive }))" />

        <template v-else-if="step === 'staff'">
          <p v-if="active.length" class="note mb-2">登録済み: {{ active.map((s) => s.name).join('、') }}</p>
          <StaffBulkAdd ref="bulk" :staff="staff" />
        </template>
        <SkillMatrix v-else-if="step === 'skills'" :staff="active" :skills="skills" :sections="draft.sections" :has-night="draft.night.need > 0" :has-on-call="hasOnCall(draft)" />

        <p v-if="error || problem" class="error mt-3" role="alert">{{ error || problem }}</p>
        <button v-if="isKind(step) || ['sections', 'nightSkills', 'onCall', 'skills'].includes(step)" class="btn-primary mt-4" :disabled="busy || !!problem" @click="answer()">
          {{ step === 'skills' ? '設定を終える' : '次へ' }}</button>
        <button v-else-if="step === 'staff'" class="btn-primary mt-4" :disabled="busy" @click="finishStaff">次へ</button>
      </section>
    </template>
    <template v-else>
      <p class="bubble-ask">設定が終わりました。後から変更できます。</p>
      <div class="flex flex-wrap gap-2">
        <RouterLink v-if="draft.night.need > 1" to="/affinities" class="btn">相性を設定する</RouterLink>
        <RouterLink to="/requests" class="btn-primary">休暇希望へ進む</RouterLink>
      </div>
    </template>
    <div ref="bottom"></div>
  </div>
</template>
