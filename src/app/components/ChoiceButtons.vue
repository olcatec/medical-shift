<script setup lang="ts" generic="T">
/** 1つ選ぶと、そのまま答えになるボタンの並び */
defineProps<{ options: { label: string; value: T }[]; disabled?: boolean }>()
const emit = defineEmits<{ pick: [value: T] }>()
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <button v-for="o in options" :key="o.label" type="button" class="btn" :disabled="disabled" @click="emit('pick', o.value)">{{ o.label }}</button>
  </div>
</template>
