<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ScheduleDoc } from '../../data/schema.ts'
import { monthLabel } from '../../domain/calendar.ts'
import { eventsOf, toIcs } from '../../domain/ics.ts'
import { download } from '../download.ts'
import { hasCalendar } from '../session.ts'
import CalendarFeed from './CalendarFeed.vue'

/** 1人分の予定を、カレンダーに取り込むファイルにする。me がない人（PC版など）は、だれの分かを選ぶ */
const props = defineProps<{ month: string; schedule: ScheduleDoc; me: string | null }>()
const picked = ref('')
const staffId = computed(() => props.me ?? picked.value)
const events = computed(() => eventsOf(props.month, props.schedule.rows[staffId.value] ?? [], props.schedule.sections))
function save() {
  const name = props.me ? '' : `_${props.schedule.staff.find((s) => s.id === staffId.value)?.name ?? ''}`
  download(`シフト_${props.month}${name}.ics`, toIcs({ staffId: staffId.value, months: [{ events: events.value, version: props.schedule.version ?? 0, updatedAt: props.schedule.updatedAt }] }), 'text/calendar')
}
</script>

<template>
  <details class="mt-3 border-t border-slate-200 pt-3 text-sm print:hidden">
    <summary class="cursor-pointer font-bold">カレンダーに入れる（Googleカレンダーなど）</summary>
    <template v-if="me && hasCalendar">
      <h3 class="mt-3 font-bold">自動で更新する</h3>
      <CalendarFeed />
      <h3 class="mt-4 font-bold">この月だけを取り込む</h3>
    </template>
    <div class="mt-2 flex flex-wrap items-center gap-2">
      <select v-if="!me" v-model="picked" class="input" aria-label="だれの予定か"><option value="" disabled>スタッフを選ぶ</option><option v-for="s in schedule.staff" :key="s.id" :value="s.id">{{ s.name }}</option></select>
      <button class="btn-primary" :disabled="!events.length" @click="save">{{ monthLabel(month) }}の予定をファイルに保存</button>
      <span v-if="staffId" class="note">{{ events.length }}件。休みの日は入れません</span>
    </div>
    <p class="mt-3 font-medium">Googleカレンダーへの入れ方</p>
    <ol class="list-decimal pl-5">
      <li>PCのブラウザでGoogleカレンダーを開きます。スマホのアプリからは取り込めません。</li>
      <li>左の「他のカレンダー」の「＋」から、「シフト」などの名前で新しいカレンダーを作ります。</li>
      <li>同じ「＋」の「インポート」で、保存したファイルと、作ったカレンダーを選びます。</li>
    </ol>
    <p class="note mt-2">取り込んだあとにシフトが変わっても、カレンダーは自動では変わりません。変わったときは、作ったカレンダーの予定を消してから、取り込み直してください。Outlookなど、.icsファイルを読めるほかのカレンダーでも使えます。</p>
  </details>
</template>
