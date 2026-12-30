<script setup lang="ts">
import { KIND_LABEL } from '../../domain/setup.ts'
import type { DayKind, Section } from '../../domain/types.ts'
import NumberField from './NumberField.vue'

defineProps<{ kinds: DayKind[] }>()
const sections = defineModel<Section[]>({ required: true })

const set = (id: string, kind: DayKind, need: number) => {
  sections.value = sections.value.map((k) => (k.id === id ? { ...k, demand: { ...k.demand, [kind]: { need } } } : k))
}
</script>

<template>
  <div class="overflow-x-auto">
    <table class="text-sm">
      <thead>
        <tr class="text-slate-600">
          <th class="text-left font-normal">部門</th>
          <th v-for="kind in kinds" :key="kind" class="px-2 font-normal">{{ kinds.length > 1 ? KIND_LABEL[kind] : '人数' }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="k in sections" :key="k.id">
          <th class="whitespace-nowrap py-1 pr-3 text-left font-medium">{{ k.name }}</th>
          <td v-for="kind in kinds" :key="kind" class="px-2 text-center">
            <NumberField :label="`${k.name} ${KIND_LABEL[kind]}の人数`" :model-value="k.demand[kind].need"
              @update:model-value="set(k.id, kind, $event)" /></td>
        </tr>
      </tbody>
    </table>
  </div>
  <p class="note mt-2">人数が1名以上の部門には、そのうち1人を必ず責任者にします。</p>
</template>
