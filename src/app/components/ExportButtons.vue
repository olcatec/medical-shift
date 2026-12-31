<script setup lang="ts">
import { Download, FileText, Printer } from '@lucide/vue'
import { useExport, type ExportSource } from '../useExport.ts'

const props = defineProps<ExportSource>()
const { busy, error, csv, print, pdf } = useExport(() => props)
</script>

<template>
  <button class="btn" @click="csv"><Download class="size-4" />CSV</button>
  <button class="btn" @click="print"><Printer class="size-4" />印刷</button>
  <button v-if="pdf" class="btn" :disabled="busy" @click="pdf"><FileText class="size-4" />PDF</button>
  <span v-if="error" class="error" role="alert">{{ error }}</span>
</template>
