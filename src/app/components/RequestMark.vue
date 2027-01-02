<script setup lang="ts">
import { Circle, Triangle, X } from '@lucide/vue'
import { REQUEST_MARK, type RequestType } from '../../domain/requests.ts'

/** 希望の印。×は文字だと小さく出るため、絵で描く。大きさは文字に合わせる */
defineProps<{ type: RequestType }>()
const ICON = { off: X, offWish: Triangle, workWish: Circle, noNight: null }
</script>

<template>
  <component :is="ICON[type]" v-if="ICON[type]" class="inline-block size-[1em] shrink-0" stroke-width="3" aria-hidden="true" />
  <span v-else class="leading-none" aria-hidden="true">{{ REQUEST_MARK[type] }}</span>
</template>
