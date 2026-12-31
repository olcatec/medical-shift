<script setup lang="ts">
defineProps<{ count?: number }>()
</script>

<template>
  <span v-if="count" class="rounded-full bg-red-700 px-1.5 text-xs font-medium leading-5 text-white"><span class="sr-only">承認待ち</span>{{ count }}<span class="sr-only">件</span></span>
</template>
