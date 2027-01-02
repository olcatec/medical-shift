<script setup lang="ts">
import { Check, TriangleAlert } from '@lucide/vue'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import type { Issue } from '../../domain/check.ts'
import { issueText, type IssueKind } from '../../domain/label.ts'
import type { Problem } from '../../domain/types.ts'

/** 確認が必要な点。種類を押すと内訳が開き、その中の1件も選べる */
const props = defineProps<{ kinds: IssueKind[]; problem: Problem }>()
/** 表で強調する指摘 */
const focus = defineModel<Issue[]>('focus', { required: true })
/** 選んだ指摘が見える所まで、表を動かす */
const emit = defineEmits<{ reveal: [issue: Issue] }>()

const opened = ref<string | null>(null)
const picked = shallowRef<Issue | null>(null)
const kind = computed(() => props.kinds.find((k) => k.label === opened.value))
watch([kind, picked], () => { focus.value = picked.value ? [picked.value] : kind.value?.issues ?? [] }, { immediate: true })
async function look(label: string | null, issue: Issue | null = null) {
  opened.value = label
  picked.value = issue
  await nextTick()
  if (focus.value[0]) emit('reveal', focus.value[0])
}
defineExpose({ /** 選んだ1件の強調をやめる */ unpick: () => { picked.value = null }, close: () => look(null) })
const isList = (k: IssueKind, i: Issue) => i.staffIds.length > 0 || i.day === null || k.issues.length === 1
</script>

<template>
  <section class="mb-3 print:hidden" aria-label="確認が必要な点">
    <div class="flex items-center gap-2 max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 max-md:py-1 md:flex-wrap">
      <span v-if="!kinds.length" class="badge badge-ok py-1"><Check class="size-4" />不足や違反はありません</span>
      <button v-for="k in kinds" :key="k.label" type="button" class="chip" :class="{ 'chip-error': k.severity === 'error' }" :aria-expanded="opened === k.label" @click="look(opened === k.label ? null : k.label)">
        <template v-if="k.severity === 'error'"><TriangleAlert class="size-4" /><span class="sr-only">違反: </span></template>{{ k.label }}<b v-if="k.count">{{ k.count }}</b></button>
    </div>
    <ul v-if="kind" class="mt-2 flex max-h-40 flex-wrap gap-x-1 gap-y-0.5 overflow-y-auto rounded-lg bg-white p-2 text-sm" :aria-label="`${kind.label}の内訳`">
      <li v-for="(i, n) in kind.issues" :key="n" :class="{ 'w-full': isList(kind, i) }">
        <button type="button" class="cursor-pointer rounded px-2 py-1 text-left hover:bg-slate-100 pointer-coarse:min-h-11" :class="{ 'bg-slate-200 font-bold': picked === i }" :aria-pressed="picked === i" :aria-label="issueText(i, problem)"
          @click="look(kind.label, picked === i ? null : i)">{{ isList(kind, i) ? issueText(i, problem) : `${i.day! + 1}日${i.amount > 1 ? `（${i.amount}名）` : ''}` }}</button>
      </li>
    </ul>
  </section>
</template>
