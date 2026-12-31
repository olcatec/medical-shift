<script setup lang="ts">
import { Download, TriangleAlert } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { ScheduleDoc } from '../../data/schema.ts'
import { eventsOf, toIcs } from '../../domain/ics.ts'
import { download } from '../download.ts'
import { hasCalendar } from '../session.ts'
import AppDialog from './AppDialog.vue'
import CalendarFeed from './CalendarFeed.vue'
import HelpTip from './HelpTip.vue'

/** 1人分の予定を、カレンダーに取り込むファイルにする。me がない人（PC版など）は、だれの分かを選ぶ */
const props = defineProps<{ month: string; schedule: ScheduleDoc; me: string | null }>()
const emit = defineEmits<{ close: [] }>()
/** 自動で更新する登録もできるか */
const feed = computed(() => !!props.me && hasCalendar.value)
const picked = ref('')
const staffId = computed(() => props.me ?? picked.value)
const events = computed(() => eventsOf(props.month, props.schedule.rows[staffId.value] ?? [], props.schedule.sections))
function save() {
  const name = props.me ? '' : `_${props.schedule.staff.find((s) => s.id === staffId.value)?.name ?? ''}`
  download(`シフト_${props.month}${name}.ics`, toIcs({ staffId: staffId.value, months: [{ events: events.value, version: props.schedule.version ?? 0, updatedAt: props.schedule.updatedAt }] }), 'text/calendar')
}
</script>

<template>
  <AppDialog title="カレンダーに入れる" @close="emit('close')">
    <CalendarFeed v-if="feed" />
    <component :is="feed ? 'details' : 'div'" class="text-sm" :class="{ 'mt-4 border-t border-slate-200 pt-3': feed }">
      <summary v-if="feed" class="cursor-pointer font-bold">この月だけをファイルで取り込む</summary>
      <ol class="steps mt-2">
        <li><div class="flex flex-1 flex-wrap items-center gap-2">
          <select v-if="!me" v-model="picked" class="input" aria-label="だれの予定か"><option value="" disabled>スタッフを選ぶ</option><option v-for="s in schedule.staff" :key="s.id" :value="s.id">{{ s.name }}</option></select>
          <button :class="feed ? 'btn' : 'btn-primary'" :disabled="!events.length" @click="save"><Download class="size-4" />{{ Number(month.slice(5)) }}月の予定をファイルに保存</button>
          <span v-if="staffId" class="note">{{ events.length }}件（休みを除く）</span></div></li>
        <li><span><b>PCのブラウザ</b>でGoogleカレンダーを開き、左の「他のカレンダー」の「＋」で「シフト」などのカレンダーを作る<br /><span class="text-slate-600">スマホのアプリからは取り込めません</span></span></li>
        <li><span>同じ「＋」の「インポート」で、ファイルと作ったカレンダーを選ぶ</span></li>
      </ol>
      <p class="mt-3 flex items-center gap-1.5 font-medium text-amber-900"><TriangleAlert class="size-4 shrink-0" />後からシフトが変わっても、反映されません
        <HelpTip about="ファイルでの取り込み" end>変わったときは、作ったカレンダーの予定を消してから、取り込み直してください。Outlookなど、.icsファイルを読めるほかのカレンダーでも使えます。</HelpTip></p>
    </component>
  </AppDialog>
</template>
