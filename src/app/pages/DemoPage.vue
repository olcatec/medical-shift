<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { check } from '../../domain/check.ts'
import type { Cell } from '../../domain/types.ts'
import { demoProblem } from '../../demo/generate.ts'
import type { SolveResult } from '../../solver/solve.ts'
import type { WorkerRequest, WorkerResponse } from '../../solver/worker.ts'

const MARK: Record<string, string> = { dialysis: '透', or: '手', cpb: '人', cath: 'カ', icu: 'I', me: '機' }
const problem = demoProblem()
const state = ref<'idle' | 'running' | 'done' | 'error'>('idle')
const message = ref('')
const ticks = ref(0)
const result = shallowRef<SolveResult | null>(null)
const issues = computed(() => (result.value?.plan ? check(problem, result.value.plan) : []))
const errors = computed(() => issues.value.filter((i) => i.severity === 'error').length)

function run() {
  state.value = 'running'
  ticks.value = 0
  // 計算中も画面が止まらないことの確認用
  const timer = setInterval(() => ticks.value++, 100)
  const worker = new Worker(new URL('../../solver/worker.ts', import.meta.url), { type: 'module' })
  const finish = (s: 'done' | 'error', m = '') => {
    clearInterval(timer)
    worker.terminate()
    message.value = m
    state.value = s
  }
  worker.onerror = (e) => finish('error', e.message)
  worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
    if (data.type === 'error') finish('error', data.message)
    if (data.type === 'done') { result.value = data.result; finish('done') }
  }
  const request: WorkerRequest = { problem, options: { timeLimit: 60 } }
  worker.postMessage(request)
}

const label = (c: Cell) => c.after ? '明' : (c.sectionId ? MARK[c.sectionId] : '') + (c.night ? '当' : '') || '休'
</script>

<template>
  <h1 class="title">シフト作成 デモ（架空データ・30名・6部門・日勤＋当直）</h1>
  <button class="btn-primary" :disabled="state === 'running'" @click="run">自動作成</button>
  <p id="status" :data-state="state" :data-ticks="ticks" :data-errors="errors" :data-status="result?.status">
    <template v-if="state === 'running'">計算中 {{ (ticks / 10).toFixed(1) }}秒</template>
    <template v-else-if="state === 'error'">失敗: {{ message }}</template>
    <template v-else-if="result">
      {{ result.seconds.toFixed(1) }}秒 / 必須条件の違反 {{ errors }}件 / 警告 {{ issues.length - errors }}件
    </template>
  </p>
  <div class="overflow-x-auto">
  <table v-if="result?.plan">
    <thead><tr><th></th><th v-for="d in problem.days" :key="d.date" :class="d.kind">{{ Number(d.date.slice(8)) }}</th></tr></thead>
    <tbody>
      <tr v-for="(s, i) in problem.staff" :key="s.id">
        <th>{{ s.name }}</th>
        <td v-for="(c, d) in result.plan[i]" :key="d" :class="[problem.days[d]!.kind, { night: c.night }]">{{ label(c) }}</td>
      </tr>
    </tbody>
  </table>
  </div>
</template>

<style scoped>
table { border-collapse: collapse; font-size: 13px; }
th, td { border: 1px solid #ccc; padding: 2px 4px; text-align: center; white-space: nowrap; }
.saturday, .sunday, .holiday { background: #f3f4f6; }
td.night { background: #c7d2fe; }
</style>
