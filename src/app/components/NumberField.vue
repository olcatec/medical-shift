<script setup lang="ts">
const props = withDefaults(defineProps<{ label: string; min?: number; max?: number }>(), { min: 0, max: 99 })
const model = defineModel<number>({ required: true })
function change(e: Event) {
  const input = e.target as HTMLInputElement
  const n = Math.round(Number(input.value))
  if (Number.isFinite(n) && input.value !== '') model.value = Math.min(props.max, Math.max(props.min, n))
  input.value = String(model.value)
}
</script>

<template>
  <input class="input w-16 text-right" type="number" inputmode="numeric" :min="min" :max="max" :aria-label="label"
    :value="model" @change="change" />
</template>
