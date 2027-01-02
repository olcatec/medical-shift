<script setup lang="ts">
import { MessageSquareText } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import type { RequestDoc } from '../../data/schema.ts'
import { addMonths, dateIn, daysOfMonth, thisMonth } from '../../domain/calendar.ts'
import { requestMessage } from '../../domain/message.ts'
import { toggleRequest, wantsOff, type RequestType } from '../../domain/requests.ts'
import { activeOf } from '../../domain/staff.ts'
import AppDialog from '../components/AppDialog.vue'
import CopyText from '../components/CopyText.vue'
import HelpTip from '../components/HelpTip.vue'
import MonthNav from '../components/MonthNav.vue'
import NumberField from '../components/NumberField.vue'
import PageStatus from '../components/PageStatus.vue'
import RequestCalendar from '../components/RequestCalendar.vue'
import RequestPicker from '../components/RequestPicker.vue'
import RequestTable from '../components/RequestTable.vue'
import StaffStepper from '../components/StaffStepper.vue'
import { hasNotify, session, tellStaff } from '../session.ts'
import { useData } from '../useData.ts'
import { useNarrow } from '../useMedia.ts'
import { useOptimistic } from '../useOptimistic.ts'
import { useTask } from '../useTask.ts'

const { store, collection, document: watchDocument, loadError } = useData()
const { busy, error, run } = useTask()
const local = session.mode === 'local'
const month = ref(addMonths(thisMonth(), 1))
const days = computed(() => daysOfMonth(month.value))
const staff = collection('staff')
const period = watchDocument('periods', month)
const requests = collection('requests', () => ({ month: month.value }))
const active = computed(() => activeOf(staff.value))

const ready = computed(() => !!staff.value && !!requests.value && period.value !== undefined)

// 募集の設定
const deadline = ref('')
const offTarget = ref(0)
const endOfDay = (date: string) => new Date(`${date}T23:59:59`)
const dateOf = (d: Date) => dateIn(thisMonth(d), d.getDate())
watch([month, period], ([, p]) => {
  if (p === undefined) return
  // 初期値: 締切は前月10日（過ぎていれば1週間後）、公休数は土日祝の日数
  const usual = dateIn(addMonths(month.value, -1), 10)
  const nextWeek = dateOf(new Date(Date.now() + 7 * 86_400_000))
  deadline.value = p?.deadline ? dateOf(p.deadline) : usual > dateOf(new Date()) ? usual : nextWeek
  offTarget.value = p?.offTarget ?? days.value.filter((d) => d.kind !== 'weekday').length
}, { immediate: true })
const notify = ref(true)
/** 募集を始めると開く。スタッフに送ってもらうため */
const showMessage = ref(false)
const savePeriod = () => run(async () => {
  const id = month.value, first = !period.value
  await store.commit([{ type: 'set', collection: 'periods', id,
    data: { deadline: local ? null : endOfDay(deadline.value), offTarget: offTarget.value } }])
  showMessage.value = first && !local
  if (first && hasNotify.value && notify.value) await tellStaff('opened', id)
})
const isOpen = computed(() => !!period.value?.deadline && period.value.deadline > new Date())

const message = computed(() => (period.value?.deadline ? requestMessage(month.value, period.value.deadline, location.origin) : ''))

// 希望の一覧
const { values, save } = useOptimistic<RequestDoc['days']>(() => Object.fromEntries((requests.value ?? []).map((r) => [r.id, r.days])), error)
const daysOf = (staffId: string) => values[`${month.value}_${staffId}`]
const type = ref<RequestType>('off')
/** 日ごとの、休み希望（×と△）の人数 */
const offs = computed(() => days.value.map((_, i) => active.value.filter((s) => { const t = daysOf(s.id)?.[i + 1]; return !!t && wantsOff(t) }).length))
const waiting = computed(() => active.value.filter((s) => !daysOf(s.id)))

// スマホでは表の欄が小さく押し間違えやすいので、1人ずつのカレンダーで入れる
const narrow = useNarrow()
const VIEWS = { person: '1人ずつ', list: '一覧' }
const view = ref<keyof typeof VIEWS>('person')
const who = ref('')
const person = computed({ get: () => active.value.find((s) => s.id === who.value)?.id ?? active.value[0]?.id ?? '', set: (id) => { who.value = id } })
const people = computed(() => active.value.map(({ id, name }) => ({ id, name, label: daysOf(id) ? name : `${name}（未入力）` })))

function tap(staffId: string, day: number) {
  const id = `${month.value}_${staffId}`, data = { month: month.value, staffId, days: toggleRequest(daysOf(staffId) ?? {}, day, type.value) }
  void save(id, data.days, () => store.commit([{ type: 'set', collection: 'requests', id, data }]))
}
</script>

<template>
  <div class="mb-3 flex flex-wrap items-center gap-2">
    <MonthNav title="休暇希望" :month="month" @go="(n) => { month = addMonths(month, n) }" />
    <span v-if="message" class="badge" :class="{ 'badge-ok': isOpen }">{{ isOpen ? '募集中' : '締め切りました' }}</span>
    <button v-if="isOpen" type="button" class="btn ml-auto" @click="showMessage = true"><MessageSquareText class="size-4" />スタッフへの案内文</button>
  </div>
  <PageStatus :error="loadError || error" :loading="!ready" />
  <template v-if="ready">
    <section class="card mb-4" :aria-label="local ? '公休数' : '募集'">
      <form class="flex flex-wrap items-center gap-4 text-sm" @submit.prevent="savePeriod">
        <label class="flex items-center gap-2">1人あたりの公休数 <NumberField v-model="offTarget" label="公休数" :max="31" />日</label>
        <label v-if="!local" class="flex items-center gap-2">希望の締切 <input v-model="deadline" class="input" type="date" required /></label>
        <label v-if="hasNotify && !period" class="flex items-center gap-2"><input v-model="notify" type="checkbox" class="size-5" />スタッフに通知する</label>
        <button class="btn-primary" :disabled="busy">{{ period ? '変更を保存' : local ? '保存' : '募集を始める' }}</button>
      </form>
    </section>

    <section class="card" aria-label="希望の一覧">
      <div v-if="narrow" class="mb-3 flex gap-1.5" role="group" aria-label="見かた">
        <button v-for="(l, k) in VIEWS" :key="k" type="button" class="page-tab" :aria-pressed="view === k" @click="view = k">{{ l }}</button>
      </div>
      <p v-if="active.length" class="mb-2 text-sm">未入力 {{ waiting.length }}名<template v-if="waiting.length && waiting.length <= 10">: {{ waiting.map((s) => s.name).join('、') }}</template></p>
      <p v-if="!active.length" class="note">先に<RouterLink to="/staff" class="text-teal-800 underline">スタッフ</RouterLink>を登録してください。</p>
      <template v-else-if="narrow && view === 'list'">
        <p class="note mb-2">欄を押すと、その人のカレンダーを開きます</p>
        <RequestTable :days="days" :staff="active" :days-of="daysOf" :offs="offs" @tap="(id) => { who = id; view = 'person' }" />
      </template>
      <template v-else>
        <StaffStepper v-if="narrow" v-model="person" class="mb-3" :options="people" />
        <RequestPicker v-model="type" class="mb-2" />
        <p class="note flex items-center">種類を選んで、{{ narrow ? '日付' : '欄' }}を押す（自動で保存）<HelpTip about="希望の入れ方">もう一度押すと消えます。休み希望（×と△）の前日には、当直もオンコールも入りません。<template v-if="narrow">日付の下の「休2」は、その日に休みを希望している人数です。</template></HelpTip></p>
        <RequestCalendar v-if="narrow" :days="days" :requests="daysOf(person) ?? {}" :offs="offs" :name="people.find((p) => p.id === person)?.name" editable @tap="(day) => tap(person, day)" />
        <RequestTable v-else :days="days" :staff="active" :days-of="daysOf" :offs="offs" @tap="tap" />
      </template>
    </section>
    <AppDialog v-if="showMessage && isOpen" title="スタッフへの案内文" @close="showMessage = false"><CopyText :text="message" /></AppDialog>
  </template>
</template>
