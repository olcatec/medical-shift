<script setup lang="ts">
import { KIND_LABEL, KINDS, SKIP_LABEL } from '../../domain/setup.ts'
import type { DayKind, OnCall, Section } from '../../domain/types.ts'
import NumberField from './NumberField.vue'

const sections = defineModel<Section[]>({ required: true })
const of = (k: Section): OnCall => k.onCall ?? { need: { weekday: 0, saturday: 0, sunday: 0, holiday: 0 }, skipLevel: 2 }
const update = (k: Section, onCall: OnCall) => { sections.value = sections.value.map((x) => (x.id === k.id ? { ...x, onCall } : x)) }
const setNeed = (k: Section, kind: DayKind, n: number) => update(k, { ...of(k), need: { ...of(k).need, [kind]: n } })
const setSkip = (k: Section, v: string) => update(k, { ...of(k), skipLevel: v === 'always' ? null : (Number(v) as 2 | 3) })
</script>

<template>
  <div class="overflow-x-auto">
    <table class="text-sm">
      <thead>
        <tr class="text-slate-600">
          <th class="text-left font-normal">部門</th>
          <th v-for="kind in KINDS" :key="kind" class="px-2 font-normal">{{ KIND_LABEL[kind] }}</th>
          <th class="px-2 text-left font-normal">当直者が対応できる夜</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="k in sections" :key="k.id">
          <th class="whitespace-nowrap py-1 pr-3 text-left font-medium">{{ k.name }}</th>
          <td v-for="kind in KINDS" :key="kind" class="px-2 text-center">
            <NumberField :label="`${k.name} ${KIND_LABEL[kind]}のオンコール`" :max="9" :model-value="of(k).need[kind]" @update:model-value="setNeed(k, kind, $event)" /></td>
          <td class="px-2">
            <select class="input" :aria-label="`${k.name} 当直者が対応できる夜`" :value="of(k).skipLevel ?? 'always'" @change="setSkip(k, ($event.target as HTMLSelectElement).value)">
              <option value="2">{{ SKIP_LABEL[2] }}</option><option value="3">{{ SKIP_LABEL[3] }}</option><option value="always">{{ SKIP_LABEL.always }}</option>
            </select>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
