import { Bot, CalendarCheck2, CalendarDays, CalendarHeart, House, SlidersHorizontal, SquarePen, Users } from '@lucide/vue'
import { computed, ref, watch, type Component } from 'vue'
import { hasAi, hasNotify, isAdmin, isKeeper, isPlanner, session, useCloud } from './session.ts'

export interface NavTab { to: string; label: string; /** 承認待ちの件数 */ waiting?: number }
export interface NavItem extends NavTab {
  /** スマホの下のタブに出す短い名前。なければ「その他」に入れる */
  short?: string
  icon: Component
  /** まとめた画面。2つ以上あれば、画面の上で切り替える */
  tabs?: NavTab[]
}

/** 参加申請の件数。管理者だけが読める */
const waiting = ref(0)
export function watchWaiting() {
  watch(() => (isAdmin.value && !session.current!.facility.suspended ? session.current!.facilityId : null), (fid, _, onCleanup) => {
    waiting.value = 0
    if (fid) onCleanup(useCloud().access.watchJoinRequests(fid, (r) => { waiting.value = r.length }, console.error))
  }, { immediate: true })
}

const some = <T>(when: unknown, ...items: T[]) => (when ? items : [])
const ai = { to: '/ai', label: 'AIとの接続' }

export const navItems = computed<NavItem[]>(() => [
  { to: '/', label: 'ホーム', short: 'ホーム', icon: House },
  { to: '/shifts', label: 'シフト表', short: 'シフト', icon: CalendarDays },
  ...some(session.current?.staffId, { to: '/my-requests', label: '自分の希望', short: isPlanner.value ? undefined : '希望', icon: CalendarHeart }),
  ...(isPlanner.value ? [
    { to: '/schedule', label: 'シフト作成', short: '作成', icon: SquarePen },
    { to: '/requests', label: '休暇希望', short: '希望', icon: CalendarCheck2 },
    { to: '/staff', label: 'スタッフ', icon: Users, tabs: [{ to: '/staff', label: '名簿' }, { to: '/skills', label: '習熟度' }, { to: '/affinities', label: '相性' }] },
    { to: '/settings', label: '設定', icon: SlidersHorizontal, waiting: waiting.value, tabs: [
      { to: '/settings', label: '勤務の条件' },
      ...some(isAdmin.value, { to: '/members', label: 'メンバーと招待', waiting: waiting.value }),
      ...some(hasNotify.value, { to: '/notify', label: '通知' }),
      ...some(isKeeper.value, { to: '/data', label: 'データ' }),
      ...some(hasAi.value, ai),
    ] },
  ] : some(hasAi.value, { ...ai, icon: Bot })),
])

const isAt = (path: string, to: string) => path === to || (to !== '/' && path.startsWith(`${to}/`))
export const isActive = (item: NavItem | NavTab, path: string) => ('tabs' in item && item.tabs ? item.tabs : [item]).some((t) => isAt(path, t.to))
