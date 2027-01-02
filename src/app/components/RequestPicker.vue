<script setup lang="ts">
import { REQUEST_LABEL, type RequestType } from '../../domain/requests.ts'
import RequestMark from './RequestMark.vue'

/** 先に希望の種類を選び、続けて日付を押していく */
defineProps<{ counts?: (type: RequestType) => number }>()
const type = defineModel<RequestType>({ required: true })
const COLOR: Record<RequestType, string> = { off: 'border-rose-500 bg-rose-100', offWish: 'border-amber-500 bg-amber-100', workWish: 'border-teal-600 bg-teal-100', noNight: 'border-indigo-500 bg-indigo-100' }
</script>

<template>
  <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="希望の種類">
    <button v-for="(l, k) in REQUEST_LABEL" :key="k" type="button" role="radio" :aria-checked="type === k" class="min-h-10 cursor-pointer rounded border-2 px-3 text-sm"
      :class="type === k ? [COLOR[k], 'font-bold'] : 'border-slate-200 bg-white'" @click="type = k">
      <RequestMark :type="k" /> {{ l }}<template v-if="counts">　{{ counts(k) }}日</template></button>
  </div>
</template>
