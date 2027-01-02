<script setup lang="ts">
import { EyeOff } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { AffinityDoc } from '../../data/schema.ts'
import { pairId } from '../../domain/requests.ts'
import { activeOf } from '../../domain/staff.ts'
import HelpTip from '../components/HelpTip.vue'
import PageStatus from '../components/PageStatus.vue'
import { useData } from '../useData.ts'
import { useTask } from '../useTask.ts'

const { store, collection, document: watchDocument, loadError } = useData()
const { busy, error, run } = useTask()
const staff = collection('staff')
const affinities = collection('affinities')
const settings = watchDocument('settings', 'main')
const STRENGTH: Record<AffinityDoc['strength'], string> = { avoid: 'できれば避ける', strong: '強く避ける' }

const a = ref('')
const b = ref('')
const strength = ref<AffinityDoc['strength']>('avoid')
const active = computed(() => activeOf(staff.value))
const name = (id: string) => staff.value?.find((s) => s.id === id)?.name ?? '（不明）'
const save = (x: AffinityDoc) => run(() => store.commit([{ type: 'set', collection: 'affinities', id: pairId(x.a, x.b), data: x }]))
async function add() {
  if (await save({ a: a.value, b: b.value, strength: strength.value })) a.value = b.value = ''
}
</script>

<template>
  <p v-if="settings && settings.night.need < 2" class="mb-4 rounded bg-amber-50 p-3 text-sm">今の設定では当直が{{ settings.night.need }}名のため、この設定は使われません。</p>
  <PageStatus :error="loadError || error" :loading="!staff || !affinities" />
  <section v-if="staff && affinities" class="card">
    <h2 class="mb-2 font-bold">当直を分けたい2人 <HelpTip about="相性">同じ夜の当直で、できるだけ一緒にならないようにします。人数が足りない日は、一緒になることがあります。</HelpTip></h2>
    <p class="note mb-3 flex items-center gap-1"><EyeOff class="size-4 shrink-0" />スタッフには見えません</p>
    <form class="mb-4 flex flex-wrap items-center gap-2" @submit.prevent="add">
      <select v-model="a" class="input" aria-label="1人目" required><option value="" disabled>1人目</option>
        <option v-for="s in active" :key="s.id" :value="s.id" :disabled="s.id === b">{{ s.name }}</option></select>
      <span>と</span>
      <select v-model="b" class="input" aria-label="2人目" required><option value="" disabled>2人目</option>
        <option v-for="s in active" :key="s.id" :value="s.id" :disabled="s.id === a">{{ s.name }}</option></select>
      <select v-model="strength" class="input" aria-label="強さ"><option v-for="(l, k) in STRENGTH" :key="k" :value="k">{{ l }}</option></select>
      <button class="btn-primary" :disabled="busy">追加</button>
    </form>
    <p v-if="affinities.length === 0" class="note">まだ設定されていません。</p>
    <ul class="divide-y divide-slate-100">
      <li v-for="x in affinities" :key="x.id" class="flex flex-wrap items-center gap-3 py-2">
        <span class="flex-1">{{ name(x.a) }} と {{ name(x.b) }}</span>
        <select class="input" aria-label="強さ" :value="x.strength" :disabled="busy"
          @change="save({ a: x.a, b: x.b, strength: ($event.target as HTMLSelectElement).value as AffinityDoc['strength'] })">
          <option v-for="(l, k) in STRENGTH" :key="k" :value="k">{{ l }}</option></select>
        <button class="btn" :disabled="busy" @click="run(() => store.commit([{ type: 'delete', collection: 'affinities', id: x.id }]))">削除</button>
      </li>
    </ul>
  </section>
</template>
