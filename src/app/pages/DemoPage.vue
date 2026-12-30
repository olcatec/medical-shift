<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { startDemo } from '../session.ts'
import { useTask } from '../useTask.ts'

const router = useRouter()
const { error, run } = useTask()
onMounted(() => run(async () => {
  await startDemo()
  await router.replace('/')
}))
</script>

<template>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <p v-else class="note">デモを準備しています…</p>
</template>
