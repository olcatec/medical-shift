<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import type { SkillDoc, StaffDoc, WithId } from '../../data/schema.ts'
import type { Level, Section } from '../../domain/types.ts'
import { session } from '../session.ts'
import { describeError } from '../useTask.ts'

const props = defineProps<{ staff: WithId<StaffDoc>[]; skills: WithId<SkillDoc>[]; sections: Section[]; hasNight: boolean; hasOnCall: boolean }>()
const LEVELS = ['未経験', '研修中', '独り立ち', 'リーダー']
const COLORS = ['bg-white text-slate-400', 'bg-amber-100', 'bg-teal-100', 'bg-teal-700 text-white']
const { store } = session.current!
const error = ref('')

// 続けて素早くタップできるよう、保存を待たずに画面へ反映する
const local = reactive<Record<string, SkillDoc>>({})
watch(() => props.skills, (v) => { for (const { id, ...doc } of v) local[id] = doc }, { immediate: true })
const of = (id: string): SkillDoc => local[id] ?? { levels: {}, canNight: false, keepSection: false, canOnCall: false }

function update(id: string, change: Partial<SkillDoc>) {
  const before = of(id), data = { ...before, ...change }
  local[id] = data
  error.value = ''
  store.commit([{ type: 'set', collection: 'skills', id, data }]).catch((e) => {
    if (local[id] === data) local[id] = before
    error.value = describeError(e)
  })
}
const cycle = (id: string, section: string) => {
  const { levels } = of(id)
  update(id, { levels: { ...levels, [section]: (((levels[section] ?? 0) + 1) % 4) as Level } })
}
</script>

<template>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <p class="note mb-2">欄をタップすると {{ LEVELS.join(' → ') }} の順に変わります。変更は自動で保存されます。</p>
  <div class="overflow-x-auto">
    <table class="text-sm">
      <thead>
        <tr>
          <th class="sticky left-0 bg-white"></th>
          <th v-for="k in sections" :key="k.id" class="whitespace-nowrap px-1 py-1 font-medium">{{ k.name }}</th>
          <th v-if="hasNight" class="whitespace-nowrap px-2 font-medium">当直に入る</th>
          <th v-if="hasOnCall" class="whitespace-nowrap px-2 font-medium" title="独り立ち以上の部門だけを担当します">オンコールに入る</th>
          <th class="whitespace-nowrap px-2 font-medium" title="同じ週は、できるだけ同じ部門を担当します">同じ部門を続ける</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="s in staff" :key="s.id">
          <th class="sticky left-0 whitespace-nowrap bg-white pr-3 text-left font-medium">{{ s.name }}</th>
          <td v-for="k in sections" :key="k.id" class="p-0.5">
            <button type="button" class="w-full min-w-18 cursor-pointer rounded border border-slate-200 px-1 py-1.5"
              :class="COLORS[of(s.id).levels[k.id] ?? 0]" :aria-label="`${s.name} ${k.name}: ${LEVELS[of(s.id).levels[k.id] ?? 0]}`"
              @click="cycle(s.id, k.id)">{{ LEVELS[of(s.id).levels[k.id] ?? 0] }}</button>
          </td>
          <td v-if="hasNight" class="text-center"><input type="checkbox" class="size-5" :aria-label="`${s.name} 当直に入る`" :checked="of(s.id).canNight"
            @change="update(s.id, { canNight: ($event.target as HTMLInputElement).checked })" /></td>
          <td v-if="hasOnCall" class="text-center"><input type="checkbox" class="size-5" :aria-label="`${s.name} オンコールに入る`" :checked="of(s.id).canOnCall ?? false"
            @change="update(s.id, { canOnCall: ($event.target as HTMLInputElement).checked })" /></td>
          <td class="text-center"><input type="checkbox" class="size-5" :aria-label="`${s.name} 同じ部門を続ける`" :checked="of(s.id).keepSection"
            @change="update(s.id, { keepSection: ($event.target as HTMLInputElement).checked })" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
