<script setup lang="ts">
/** 画面の上に出す、失敗の理由と読み込み中の表示 */
defineProps<{ error?: string; loading?: boolean }>()
</script>

<template>
  <p v-if="error" class="error mb-2" role="alert">{{ error }}</p>
  <p v-else-if="loading" class="note">読み込み中…</p>
</template>
