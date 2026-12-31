<script setup lang="ts">
import { Undo2 } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { VersionDoc, WithId } from '../../data/schema.ts'
import type { Day } from '../../domain/types.ts'
import { diffShifts, newestFirst, type Snapshot } from '../../domain/versions.ts'
import AppDialog from './AppDialog.vue'
import ScheduleTable from './ScheduleTable.vue'

const props = defineProps<{
  versions: WithId<VersionDoc>[]; days: Day[]; draft: Snapshot | null; busy: boolean
  /** 公開中の版 */
  current: number | null
}>()
const emit = defineEmits<{ restore: [version: VersionDoc]; close: [] }>()
const list = computed(() => newestFirst(props.versions))
const openId = ref<string | null>(null)
const open = computed(() => list.value.find((v) => v.id === openId.value))
const marks = computed(() => (open.value && props.draft
  ? Object.fromEntries(Object.entries(diffShifts(open.value, props.draft)).map(([id, c]) => [id, c.map((x) => x.day - 1)])) : {}))
const count = computed(() => Object.values(marks.value).reduce((n, days) => n + days.length, 0))
</script>

<template>
  <AppDialog title="公開した版" wide @close="emit('close')">
    <ul class="text-sm">
      <li v-for="v in list" :key="v.id" class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 py-1.5">
        <span class="font-medium">第{{ v.version }}版</span>
        <span>{{ v.publishedAt.toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' }) }}</span>
        <span v-if="v.publishedBy">{{ v.publishedBy }}</span>
        <span v-if="v.version === current" class="badge badge-ok">公開中</span>
        <span class="text-slate-600">{{ v.note }}</span>
        <button class="btn ml-auto" :aria-expanded="openId === v.id" :aria-label="`第${v.version}版を${openId === v.id ? '閉じる' : '見る'}`" @click="openId = openId === v.id ? null : v.id">{{ openId === v.id ? '閉じる' : '見る' }}</button>
      </li>
    </ul>
    <div v-if="open" class="mt-3" role="region" :aria-label="`第${open.version}版の内容`">
      <div class="mb-2 flex flex-wrap items-center gap-3">
        <p class="text-sm">{{ !draft ? '' : count ? `「変」は、今の下書きと違う日です（${count}か所）。` : '今の下書きと同じです。' }}</p>
        <button v-if="count || !draft" class="btn" :disabled="busy" @click="emit('restore', open)"><Undo2 class="size-4" />この版を下書きに戻す</button>
      </div>
      <ScheduleTable :days="days" :staff="open.staff" :sections="open.sections" :rows="open.rows" :changed="marks" />
    </div>
  </AppDialog>
</template>
