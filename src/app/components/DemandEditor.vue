<script setup lang="ts">
import { KIND_LABEL } from '../../domain/setup.ts'
import type { DayKind, Section } from '../../domain/types.ts'
import NumberField from './NumberField.vue'

defineProps<{ kinds: DayKind[] }>()
const sections = defineModel<Section[]>({ required: true })

function set(id: string, kind: DayKind, key: 'need' | 'leaders', value: number) {
  sections.value = sections.value.map((k) => {
    if (k.id !== id) return k
    const demand = { ...k.demand[kind], [key]: value }
    demand.leaders = Math.min(demand.leaders, demand.need)
    return { ...k, demand: { ...k.demand, [kind]: demand } }
  })
}
</script>

<template>
  <div class="overflow-x-auto">
    <table class="text-sm">
      <thead>
        <tr v-if="kinds.length > 1">
          <th></th><th v-for="kind in kinds" :key="kind" colspan="2" class="px-2">{{ KIND_LABEL[kind] }}</th>
        </tr>
        <tr class="text-slate-600">
          <th class="text-left font-normal">部門</th>
          <template v-for="kind in kinds" :key="kind">
            <th class="px-2 font-normal">人数</th><th class="px-2 font-normal">うちリーダー</th>
          </template>
        </tr>
      </thead>
      <tbody>
        <tr v-for="k in sections" :key="k.id">
          <th class="whitespace-nowrap py-1 pr-3 text-left font-medium">{{ k.name }}</th>
          <template v-for="kind in kinds" :key="kind">
            <td class="px-2 text-center"><NumberField :label="`${k.name} ${KIND_LABEL[kind]}の人数`" :model-value="k.demand[kind].need"
              @update:model-value="set(k.id, kind, 'need', $event)" /></td>
            <td class="px-2 text-center"><NumberField :label="`${k.name} ${KIND_LABEL[kind]}のリーダー`" :max="k.demand[kind].need"
              :model-value="k.demand[kind].leaders" @update:model-value="set(k.id, kind, 'leaders', $event)" /></td>
          </template>
        </tr>
      </tbody>
    </table>
  </div>
</template>
