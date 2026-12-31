<script setup lang="ts">
import { Check, Plus } from '@lucide/vue'
import { computed, ref } from 'vue'
import { CATALOG, newSection } from '../../domain/setup.ts'
import type { Section } from '../../domain/types.ts'
import { session } from '../session.ts'

const sections = defineModel<Section[]>({ required: true })
const custom = ref('')
// 候補にない部門は、追加した順に後ろへ並べる
const options = computed(() => [
  ...CATALOG.map((c) => sections.value.find((k) => k.id === c.id) ?? c),
  ...sections.value.filter((k) => !CATALOG.some((c) => c.id === k.id)),
])
const selected = (id: string) => sections.value.some((k) => k.id === id)

function toggle(o: { id: string; name: string }) {
  sections.value = selected(o.id) ? sections.value.filter((k) => k.id !== o.id) : [...sections.value, newSection(o.id, o.name)]
}
function add() {
  const name = custom.value
  custom.value = ''
  if (name && !sections.value.some((k) => k.name === name)) {
    sections.value = [...sections.value, newSection(session.current!.store.newId(), name)]
  }
}
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <button v-for="o in options" :key="o.id" type="button" class="btn" :class="{ 'border-teal-700 bg-teal-50 font-bold': selected(o.id) }"
      :aria-pressed="selected(o.id)" @click="toggle(o)"><Check v-if="selected(o.id)" class="size-4" />{{ o.name }}</button>
  </div>
  <form class="mt-3 flex gap-2" @submit.prevent="add">
    <input v-model.trim="custom" class="input" placeholder="ほかの部門" aria-label="ほかの部門の名前" maxlength="30" />
    <button class="btn"><Plus class="size-4" />追加</button>
  </form>
</template>
