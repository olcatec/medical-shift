<script setup lang="ts">
import { Check, MessagesSquare } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { plain } from '../../data/plain.ts'
import { DEFAULT_MAX_OFF_CUT } from '../../domain/build.ts'
import { KINDS, withSections, type Settings } from '../../domain/setup.ts'
import DemandEditor from '../components/DemandEditor.vue'
import HelpTip from '../components/HelpTip.vue'
import NightSkillsEditor from '../components/NightSkillsEditor.vue'
import NumberField from '../components/NumberField.vue'
import OnCallEditor from '../components/OnCallEditor.vue'
import PageStatus from '../components/PageStatus.vue'
import SectionsEditor from '../components/SectionsEditor.vue'
import { useData } from '../useData.ts'
import { useTask } from '../useTask.ts'

const { store, document: watchDocument, loadError } = useData()
const saved = watchDocument('settings', 'main')
const { busy, error, run } = useTask()
const draft = ref<Settings | null>(null)
const strip = ({ id: _, ...s }: Settings & { id: string }): Settings => plain(s)
const dirty = computed(() => !!saved.value && !!draft.value && JSON.stringify(draft.value) !== JSON.stringify(strip(saved.value)))
// ほかの人の変更は、自分が編集していないときだけ取り込む
let base = ''
watch(saved, (v) => {
  if (!v) return
  if (!draft.value || JSON.stringify(draft.value) === base) draft.value = strip(v)
  base = JSON.stringify(strip(v))
}, { immediate: true })
onBeforeRouteLeave(() => !dirty.value || confirm('保存していない変更があります。移動しますか？'))

const save = () => run(async () => {
  if (draft.value!.sections.length === 0) throw new Error('部門を1つ以上選んでください')
  await store.commit([{ type: 'set', collection: 'settings', id: 'main', data: draft.value! }])
})
</script>

<template>
  <PageStatus :error="loadError" :loading="saved === undefined" />
  <p v-if="saved === null && !draft"><RouterLink to="/setup" class="text-teal-800 underline">初期設定</RouterLink>から始めてください。</p>
  <form v-else-if="draft" class="flex flex-col gap-4" @submit.prevent="save">
    <section class="card">
      <div class="mb-2 flex items-center justify-between gap-2"><h2 class="font-bold">部門</h2><RouterLink to="/setup" class="btn"><MessagesSquare class="size-4" />質問形式で見直す</RouterLink></div>
      <SectionsEditor :model-value="draft.sections" @update:model-value="draft = withSections(draft!, $event)" />
    </section>
    <section class="card">
      <h2 class="mb-2 font-bold">必要人数</h2>
      <DemandEditor v-model="draft.sections" :kinds="KINDS" />
      <div class="mt-3 flex flex-wrap items-center gap-3 text-sm">
        人が余った日に配置する部門
        <label v-for="k in draft.sections" :key="k.id" class="flex items-center gap-1"><input v-model="k.absorbsSurplus" type="checkbox" />{{ k.name }}</label>
      </div>
    </section>
    <section class="card">
      <h2 class="mb-2 font-bold">オンコール</h2>
      <OnCallEditor v-model="draft.sections" />
    </section>
    <section class="card flex flex-col gap-3">
      <h2 class="font-bold">当直・連勤・公休</h2>
      <label class="flex items-center gap-2 text-sm">当直の人数 <NumberField v-model="draft.night.need" label="当直の人数" :max="9" />名</label>
      <template v-if="draft.night.need > 0">
        <label class="flex items-center gap-2 text-sm"><input v-model="draft.night.includesDay" type="checkbox" />平日は日勤に続けて当直に入る</label>
        <label class="flex items-center gap-2 text-sm">同じ人の次の当直は、最短で <NumberField v-model="draft.night.minGap" label="当直の間隔" :min="2" :max="14" />日後</label>
        <p class="flex items-center text-sm">当直に必要な、各部門ができる人<HelpTip about="当直に必要な人">習熟度が2以上の人を数えます。0なら条件にしません。</HelpTip></p>
        <NightSkillsEditor v-model="draft.night" :sections="draft.sections" />
      </template>
      <label class="flex items-center gap-2 text-sm">連続勤務は <NumberField v-model="draft.maxConsecutive" label="連続勤務の上限" :min="2" :max="12" />日まで（当直明けを含む）</label>
      <label class="flex items-center gap-2 text-sm">人手が足りないとき、公休を1人あたり <NumberField :model-value="draft.maxOffCut ?? DEFAULT_MAX_OFF_CUT" label="減らせる公休数" :max="10" @update:model-value="draft.maxOffCut = $event" />日まで減らす</label>
    </section>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div class="sticky bottom-0 -mx-4 border-t border-slate-200 bg-slate-50 px-4 py-3 max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))]"><button class="btn-primary" :disabled="busy || !dirty"><Check class="size-4" />{{ dirty ? '保存' : '保存済み' }}</button></div>
  </form>
</template>
