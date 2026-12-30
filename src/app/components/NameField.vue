<script setup lang="ts">
// ほかの項目の保存で画面が描き直されても入力途中の文字が消えないよう、独立した部品にする
const props = defineProps<{ id: string; name: string; save: (id: string, change: { name: string }) => Promise<boolean> }>()
async function rename(e: Event) {
  const input = e.target as HTMLInputElement
  const next = input.value.trim()
  if (!next || next === props.name || !(await props.save(props.id, { name: next }))) input.value = props.name
}
</script>

<template>
  <input class="input" :value="name" :aria-label="`${name}の氏名`" maxlength="100" @change="rename" />
</template>
