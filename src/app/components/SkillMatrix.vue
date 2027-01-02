<script setup lang="ts">
import { TriangleAlert } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { SkillDoc, StaffDoc, WithId } from '../../data/schema.ts'
import { KINDS, LEVEL_LABEL } from '../../domain/setup.ts'
import type { Level, Section } from '../../domain/types.ts'
import { session } from '../session.ts'
import { useOptimistic } from '../useOptimistic.ts'
import { isChecked } from '../useTask.ts'
import HelpTip from './HelpTip.vue'

const props = defineProps<{ staff: WithId<StaffDoc>[]; skills: WithId<SkillDoc>[]; sections: Section[]; hasNight: boolean; hasOnCall: boolean }>()
const COLORS = ['bg-white text-slate-500', 'bg-amber-100', 'bg-teal-100', 'bg-teal-700 text-white']
const { store } = session.current!
const error = ref('')

const { values, save } = useOptimistic<SkillDoc>(() => Object.fromEntries(props.skills.map(({ id, ...doc }) => [id, doc])), error)
const of = (id: string): SkillDoc => values[id] ?? { levels: {}, canNight: false, keepSection: false, canOnCall: false }

function update(id: string, change: Partial<SkillDoc>) {
  const data = { ...of(id), ...change }
  void save(id, data, () => store.commit([{ type: 'set', collection: 'skills', id, data }]))
}
const cycle = (id: string, section: string) => {
  const { levels } = of(id)
  update(id, { levels: { ...levels, [section]: (((levels[section] ?? 0) + 1) % 4) as Level } })
}
type Flag = 'canNight' | 'canOnCall' | 'keepSection'
const flags = computed(() => ([['canNight', '当直に入る', props.hasNight], ['canOnCall', 'オンコールに入る', props.hasOnCall], ['keepSection', '同じ部門を続ける', true]] as [Flag, string, boolean][])
  .flatMap(([key, label, shown]) => (shown ? [{ key, label }] : [])))
// 動いている部門には必ず責任者を置くため、いない部門を先に知らせる
const noLead = computed(() => props.sections.filter((k) => KINDS.some((d) => k.demand[d].need > 0) && !props.staff.some((s) => of(s.id).levels[k.id] === 3)))
</script>

<template>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <div class="note mb-2 flex items-center">欄を押すたびに変わります（自動で保存）
    <HelpTip about="習熟度"><ul class="flex flex-col gap-2">
      <li><b>3 責任者</b>: 部門が動いている日は、必ず1人置きます。1部門に2〜3人いると組みやすくなります。</li>
      <li><b>2 単独可</b>: 1人で業務ができます。当直にいる夜は、その部門のオンコールが不要になります。</li>
      <li><b>1 見習い</b>: 必要人数には数えず、責任者がいる日にだけ置きます。</li>
      <li><b>オンコールに入る</b>: 単独可と責任者の部門だけを担当します。</li>
      <li><b>同じ部門を続ける</b>: 同じ週は、できるだけ同じ部門を担当します。</li></ul></HelpTip></div>
  <p v-if="noLead.length" class="mb-2 flex items-center gap-1.5 rounded-lg bg-amber-50 p-2 text-sm" role="status"><TriangleAlert class="size-4 shrink-0" />責任者がまだいない部門: {{ noLead.map((k) => k.name).join('、') }}</p>
  <div class="grid-frame">
    <table class="text-sm">
      <thead>
        <tr>
          <td class="corner-cell"></td>
          <th v-for="k in sections" :key="k.id" class="head-cell whitespace-nowrap bg-white px-1 py-1 font-medium">{{ k.name }}</th>
          <th v-for="f in flags" :key="f.key" class="head-cell whitespace-nowrap bg-white px-2 font-medium">{{ f.label }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="s in staff" :key="s.id">
          <th class="name-cell">{{ s.name }}</th>
          <td v-for="k in sections" :key="k.id" class="p-0.5">
            <button type="button" class="w-full min-w-18 cursor-pointer rounded border border-slate-200 px-1 py-1.5"
              :class="COLORS[of(s.id).levels[k.id] ?? 0]" :aria-label="`${s.name} ${k.name}: ${LEVEL_LABEL[of(s.id).levels[k.id] ?? 0]}`"
              @click="cycle(s.id, k.id)">{{ LEVEL_LABEL[of(s.id).levels[k.id] ?? 0] }}</button>
          </td>
          <td v-for="f in flags" :key="f.key" class="text-center"><input type="checkbox" class="size-5" :aria-label="`${s.name} ${f.label}`" :checked="of(s.id)[f.key] ?? false"
            @change="update(s.id, { [f.key]: isChecked($event) })" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
