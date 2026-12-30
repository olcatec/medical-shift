<script setup lang="ts">
import type { NightRule, Section } from '../../domain/types.ts'
import NumberField from './NumberField.vue'

defineProps<{ sections: Section[] }>()
const night = defineModel<NightRule>({ required: true })
const count = (id: string) => night.value.skills.find((r) => r.sectionId === id)?.count ?? 0
function set(sectionId: string, n: number) {
  const rest = night.value.skills.filter((r) => r.sectionId !== sectionId)
  night.value = { ...night.value, skills: n ? [...rest, { sectionId, minLevel: 2, count: n }] : rest }
}
</script>

<template>
  <div class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
    <label v-for="k in sections" :key="k.id" class="flex items-center gap-2">{{ k.name }}
      <NumberField :label="`当直者のうち${k.name}ができる人数`" :max="night.need" :model-value="Math.min(count(k.id), night.need)" @update:model-value="set(k.id, $event)" />名以上
    </label>
  </div>
</template>
