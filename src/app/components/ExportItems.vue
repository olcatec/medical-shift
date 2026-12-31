<script setup lang="ts">
import { Download, FileText, Printer } from '@lucide/vue'
import type { useExport } from '../useExport.ts'

/** 「⋯」の中の書き出し。枠が閉じても結果を伝えられるよう、状態は画面の側が持つ */
defineProps<{ exporter: ReturnType<typeof useExport> }>()
</script>

<template>
  <button type="button" class="menu-item" @click="exporter.csv"><Download class="size-4.5" />CSV</button>
  <button type="button" class="menu-item" @click="exporter.print"><Printer class="size-4.5" />印刷</button>
  <button v-if="exporter.pdf" type="button" class="menu-item" :disabled="exporter.busy.value" @click="exporter.pdf"><FileText class="size-4.5" />PDF</button>
</template>
