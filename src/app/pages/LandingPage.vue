<script setup lang="ts">
import { Play } from '@lucide/vue'
import { computed, ref } from 'vue'
import LoginButton from '../components/LoginButton.vue'
import edit from '../landing/lp-edit.webp'
import print from '../landing/lp-print.webp'
import requests from '../landing/lp-requests.webp'
import schedule from '../landing/lp-schedule.webp'
import { useCloud } from '../session.ts'

const { access, config } = useCloud()
/** 利用者が自分で病院を登録できるか */
const open = ref(false)
void access.canSignUp().then((v) => { open.value = v })
const loginLabel = config.handoff ? `${config.handoff.label}でログイン` : 'ログイン'

/** シフト表のマス。色と印は、実際の表（ScheduleTable.vue）に合わせる */
const RULES: { cells: [text: string, color?: string, mark?: string][]; title: string; text: string }[] = [
  { cells: [['当', 'bg-indigo-300'], ['明', 'bg-indigo-100']], title: '当直の翌日は明け', text: '当直の間隔と、連勤の上限も守ります。' },
  { cells: [['休', '', '×']], title: '「休み必須」は必ず休み', text: '前の日には、当直もオンコールも入れません。' },
  { cells: [['手', 'bg-emerald-100'], ['心', 'bg-amber-100']], title: 'どの部門にも責任者を1人', text: '置けない日は、公開の前に知らせます。' },
  { cells: [['休*']], title: '要らない夜は、オンコールなし', text: '当直者だけで足りる夜は、自宅待機を減らせます。' },
  { cells: [['当', 'bg-indigo-300'], ['当', 'bg-indigo-300']], title: '当直の組み合わせに配慮', text: '避けたい2人を設定できます。スタッフには見えません。' },
  { cells: [['透', 'bg-sky-100'], ['透', 'bg-sky-100']], title: '部門の回り方は、人ごとに', text: '続けて入る人と、いろいろ回る人を分けられます。' },
]
const STEPS = [
  { title: '希望をスマホで集める', text: 'スタッフは日付をタップして提出するだけ。理由は聞きません。', image: requests, width: 390, height: 800, alt: 'カレンダーの日付をタップして希望を出す、スマホの画面' },
  { title: '自動で作り、手で直す', text: '直した日は固定され、作り直しても変わりません。', image: edit, width: 898, height: 950, alt: '1人の1日の予定を変える画面。部門ごとの習熟度と、本人の希望が分かる' },
  { title: '公開して配る', text: 'スタッフはスマホで確認できます。印刷、PDF、CSVにも出せます。', image: print, width: 2246, height: 1100, wide: true, alt: '印刷した1か月のシフト表' },
]
const LEVELS = [
  { name: '3 責任者', color: 'bg-teal-700 text-white', text: '部門が動く日は、必ず1人置きます。' },
  { name: '2 単独可', color: 'bg-teal-100', text: '1人で業務ができます。当直の夜は、その部門のオンコールが要りません。' },
  { name: '1 見習い', color: 'bg-amber-100', text: '必要人数には数えず、責任者がいる日に置きます。' },
]
const FAQ = computed(() => [
  { q: '病院で使い始めるには？', a: open.value
    ? `${config.handoff?.label ?? 'アカウント'}でログインし、病院を登録すると、すぐに初期設定を始められます。アカウントがなければ、ログイン画面の「新規登録」から作れます。スタッフは、管理者が送る招待リンクから参加します。`
    : '運営者が病院を登録し、管理者になる方へ専用のリンクを送ります。スタッフは、管理者が送る招待リンクから参加します。' },
  { q: '臨床工学技士のほかの職種でも使えますか？', a: '部門の名前と人数は自由に変えられます。今は、日勤、当直、オンコールの組み合わせだけに対応しています。看護師の3交代には、まだ対応していません。' },
  { q: '希望はすべて通りますか？', a: '「休み必須」は必ず守ります。「できれば休み」や当直の免除は、人数や公平さとの兼ね合いで通らないことがあり、その場合は画面で分かります。' },
  { q: '勤怠や給与も管理できますか？', a: '扱いません。有休の残日数、残業、給与の計算や、労働基準法に適合しているかの判定は、別の仕組みで行ってください。患者の情報も扱いません。' },
  { q: 'データは誰が見られますか？', a: '別の病院のデータは、互いに見えません。習熟度と当直の相性は、管理者とシフト作成者だけが見られます。' },
])
</script>

<template>
  <div class="bg-white [&_:is(h1,h2,h3)]:text-balance [&_:is(h1,h2,h3)]:[word-break:auto-phrase]">
    <section class="lp pt-10 pb-8 sm:pt-16">
      <h1 class="text-[2.1rem] leading-tight font-extrabold sm:text-6xl">来月のシフト、<br />下書きは自動で。</h1>
      <p class="mt-5 max-w-xl leading-relaxed text-slate-600 sm:text-lg sm:leading-relaxed">部門配置、当直、オンコールを、休み希望と習熟度に合わせてまとめて組みます。臨床工学技士のためのシフト作成ツールです。</p>
      <div class="mt-7 flex flex-wrap gap-3">
        <RouterLink to="/demo" class="btn-primary px-6 py-3 text-base"><Play class="size-4.5" />デモを試す</RouterLink>
        <LoginButton class="px-6 py-3 text-base">{{ loginLabel }}</LoginButton>
      </div>
      <p class="note mt-3">デモは登録なしで、架空の30名を使って試せます。</p>
    </section>

    <figure class="border-y border-slate-200 bg-slate-50 py-6">
      <div class="lp">
        <div class="overflow-x-auto rounded-lg border border-slate-200 bg-white p-3" tabindex="0" role="group" aria-label="自動作成したシフト表の例。横に動かせます">
          <img :src="schedule" width="2090" height="962" class="h-auto w-full min-w-[860px]" alt="職員ごとの1か月のシフト表。透析、手術室、心カテなどの部門と、当直、明け、休みが色分けされている" />
        </div>
        <figcaption class="note mt-3">自動作成したままの表です（架空の30名のうち14名）。右上の印は本人の希望です。</figcaption>
      </div>
    </figure>

    <section class="lp py-14 sm:py-20">
      <h2 class="lp-title">頭の中で確かめていた条件を、最初から守る</h2>
      <ul class="mt-8 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="r in RULES" :key="r.title" class="flex gap-4 border-t border-slate-200 py-5">
          <span class="flex w-22 shrink-0" aria-hidden="true">
            <span v-for="([text, color, mark], i) in r.cells" :key="i" class="relative -mr-px grid size-11 place-items-center border border-slate-300" :class="color">{{ text }}<b v-if="mark" class="absolute top-0 right-0.5 text-sm leading-none text-red-700">{{ mark }}</b></span>
          </span>
          <div><h3 class="font-bold">{{ r.title }}</h3><p class="note mt-1">{{ r.text }}</p></div>
        </li>
      </ul>
    </section>

    <section class="bg-slate-50 py-14 sm:py-20">
      <div class="lp">
        <h2 class="lp-title">集めて、作って、配る</h2>
        <ol class="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-3 lg:gap-8">
          <li v-for="(s, i) in STEPS" :key="s.title">
            <!-- 縮めると読めないので、上の部分だけを見せる -->
            <div class="h-80 overflow-hidden rounded-xl border border-slate-200 bg-teal-50 px-5 pt-5">
              <img :src="s.image" :width="s.width" :height="s.height" loading="lazy" :alt="s.alt" class="h-auto rounded-t-lg border border-slate-200 bg-white" :class="s.wide ? 'w-[46rem] max-w-none p-3' : 'mx-auto w-full max-w-xs'" />
            </div>
            <h3 class="mt-4 flex items-center gap-2 text-lg font-bold"><span class="grid size-7 shrink-0 place-items-center rounded-full bg-teal-700 text-sm text-white">{{ i + 1 }}</span>{{ s.title }}</h3>
            <p class="mt-1 text-slate-600">{{ s.text }}</p>
          </li>
        </ol>
      </div>
    </section>

    <section class="lp grid gap-8 py-14 sm:py-20 lg:grid-cols-[2fr_3fr] lg:gap-16">
      <h2 class="lp-title">習熟度は、部門ごとに3段階</h2>
      <dl>
        <div v-for="l in LEVELS" :key="l.name" class="flex items-start gap-4 border-t border-slate-200 py-4">
          <dt class="w-22 shrink-0 rounded py-1 text-center text-sm font-bold" :class="l.color">{{ l.name }}</dt><dd class="pt-0.5">{{ l.text }}</dd>
        </div>
      </dl>
    </section>

    <section class="lp grid gap-8 pb-14 sm:pb-20 lg:grid-cols-[2fr_3fr] lg:gap-16">
      <h2 class="lp-title">よくある質問</h2>
      <div>
        <details v-for="f in FAQ" :key="f.q" class="border-t border-slate-200">
          <summary class="cursor-pointer py-4 font-bold">{{ f.q }}</summary>
          <p class="pb-5 leading-relaxed text-slate-600">{{ f.a }}</p>
        </details>
      </div>
    </section>

    <section class="bg-teal-900 py-14 text-white sm:py-16">
      <div class="lp flex flex-wrap items-center justify-between gap-6">
        <h2 class="lp-title">まずは、デモで<span class="whitespace-nowrap">1か月分</span>を作ってみる</h2>
        <div class="flex flex-wrap gap-3">
          <RouterLink to="/demo" class="btn border-white px-6 py-3 text-base font-medium text-teal-900"><Play class="size-4.5" />デモを試す</RouterLink>
          <LoginButton v-if="open" class="border-white bg-transparent px-6 py-3 text-base hover:bg-teal-800">病院を登録して始める</LoginButton>
          <RouterLink v-if="config.landing?.contact === 'form'" to="/contact" class="btn border-white bg-transparent px-6 py-3 text-base hover:bg-teal-800">お問い合わせ</RouterLink>
          <a v-else-if="config.landing?.contact" :href="config.landing.contact" class="btn border-white bg-transparent px-6 py-3 text-base hover:bg-teal-800">導入を相談する</a>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
@reference '../style.css';
.lp { @apply mx-auto w-full max-w-6xl px-4 sm:px-6; }
.lp-title { @apply text-2xl leading-snug font-extrabold sm:text-3xl; }
</style>
