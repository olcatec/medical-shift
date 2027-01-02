import { FirebaseError } from 'firebase/app'
import { onAuthStateChanged, signOut, type Auth, type User } from 'firebase/auth'
import { computed, markRaw, shallowReactive } from 'vue'
import { addMonths, thisMonth } from '../domain/calendar.ts'
import { openAccess, type Access, type Membership } from '../data/access.ts'
import { openFirestoreStore } from '../data/firestore.ts'
import { openLocalStore } from '../data/local.ts'
import type { FacilityDoc, Role } from '../data/schema.ts'
import type { FacilityStore } from '../data/store.ts'
import { desktop } from './desktop.ts'
import { disablePush, resumePush } from './push.ts'
import { connectFirebase, loadConfig, type AppConfig } from './firebase.ts'
import { endReason } from './handoff.ts'

export interface Current {
  /** PC版では null */
  facilityId: string | null
  facility: FacilityDoc
  role: Role
  staffId: string | null
  store: FacilityStore
}

export const session = shallowReactive({
  /** local: ログインなしで、この端末だけで使う（PC版とデモ） */
  mode: (desktop ? 'local' : 'cloud') as 'local' | 'cloud',
  demo: false,
  phase: 'loading' as 'loading' | 'signed-out' | 'signed-in' | 'failed',
  error: '',
  /** 期限が過ぎてログアウトした */
  expired: false,
  user: null as User | null,
  /** null は読み込み中 */
  memberships: null as Membership[] | null,
  current: null as Current | null,
  /** サーバーにまだ届いていない保存の数。通信できない間は減らない */
  pending: 0,
})
export const isPlanner = computed(() => session.current?.role === 'admin' || session.current?.role === 'scheduler')
/** 全データの書き出しと置き換えができる人。PC版では使う人全員 */
export const isKeeper = computed(() => session.current?.role === 'admin')
/** AIとの接続の画面を出すか。Web版では、使える環境で、管理者が許可している場合だけ（管理者には常に出す） */
export const hasAi = computed(() => session.demo ? false : session.mode === 'local' ? !!desktop
  : !!session.current && !!cloud?.config.mcp && (isAdmin.value || !!session.current.facility.mcp))
/** お知らせを使えるか。Web版で、設定がある環境だけ */
export const hasNotify = computed(() => session.mode === 'cloud' && !!session.current && !!cloud?.config.notify)
/** カレンダー登録用のURLを使えるか。表に載っている人の、Web版だけ */
export const hasCalendar = computed(() => session.mode === 'cloud' && !!session.current?.staffId && !!cloud?.config.calendar)
export const isAdmin = computed(() => session.mode === 'cloud' && session.current?.role === 'admin')

let cloud: { config: AppConfig; auth: Auth; access: Access; open: (fid: string) => FacilityStore } | null = null
/** Firebase版だけで使う機能。PC版で呼ぶのは誤り */
export function useCloud() {
  if (!cloud) throw new Error('この機能はFirebase版でのみ使えます')
  return cloud
}

export async function startSession() {
  try {
    if (desktop) {
      const store = markRaw(await openLocalStore(desktop))
      desktop.onClosing(async () => { await store.readAll() })
      desktop.onTool(async (name, args) => (await import('./desktopTools.ts')).runDesktopTool(store, name, args))
      session.current = {
        facilityId: null, facility: { name: '', suspended: false }, role: 'admin', staffId: null,
        store,
      }
      session.phase = 'signed-in'
      return
    }
    const config = await loadConfig()
    const { auth, db } = await connectFirebase(config)
    cloud = { config, auth, access: openAccess(db), open: (fid) => openFirestoreStore(db, fid, (n) => { session.pending += n }) }
    let stop = () => {}
    onAuthStateChanged(auth, async (user) => {
      if (session.demo) return
      stop()
      stop = () => {}
      if (user && config.handoff) {
        session.phase = 'loading'
        try {
          const reason = endReason((await user.getIdTokenResult()).claims, config.handoff.mark, Date.now())
          if (auth.currentUser !== user || session.demo) return
          if (reason) {
            session.expired = reason === 'expired'
            await disablePush().catch(console.error)
            return await signOut(auth)
          }
        } catch (e) {
          return fail(e)
        }
      }
      Object.assign(session, { user, memberships: null, current: null, phase: user ? 'signed-in' : 'signed-out' })
      if (!user) return
      stop = cloud!.access.watchMemberships(user.uid, onMemberships, fail)
      void resumePush(user)
    })
  } catch (e) {
    fail(e)
  }
}

/** 架空のデータで全機能を試す。どこにも保存せず、ページを開き直すと終わる */
export async function startDemo() {
  session.demo = true
  const { demoPersistence } = await import('../demo/data.ts')
  const store = markRaw(await openLocalStore(demoPersistence(addMonths(thisMonth(), 1))))
  Object.assign(session, {
    mode: 'local', phase: 'signed-in', user: null, memberships: null,
    current: { facilityId: null, facility: { name: 'デモ病院', suspended: false }, role: 'admin', staffId: null, store } satisfies Current,
  })
}
export const leaveDemo = () => location.assign('/')

function fail(e: unknown) {
  if (session.demo) return
  session.error = desktop && e instanceof SyntaxError ? 'データファイルが壊れています' : e instanceof Error ? e.message : String(e)
  session.phase = 'failed'
}

function onMemberships(memberships: Membership[]) {
  if (session.demo) return
  session.memberships = memberships
  const id = session.current?.facilityId ?? localStorage.getItem('facility')
  const next = memberships.find((m) => m.facilityId === id) ?? (memberships.length === 1 ? memberships[0] : undefined)
  if (next) void selectFacility(next)
  else session.current = null
}

export async function selectFacility(m: Membership) {
  try {
    const { access, open } = useCloud()
    const same = session.current?.facilityId === m.facilityId ? session.current : null
    const facility = await access.getFacility(m.facilityId)
    // 待っている間にログアウトや所属の変更があれば、古い結果は使わない
    if (session.demo || !facility || !session.memberships?.includes(m)) return
    localStorage.setItem('facility', m.facilityId)
    session.current = {
      facilityId: m.facilityId, facility, role: m.role, staffId: m.staffId,
      store: same?.store ?? markRaw(open(m.facilityId)),
    }
  } catch (e) {
    if (!session.memberships?.includes(m)) return
    // 読み込みと同時に除名された場合。所属一覧の更新が続けて届くので、エラー画面にはしない
    if (e instanceof FirebaseError && e.code === 'permission-denied') session.current = null
    else fail(e)
  }
}
/** 保存のあとにスタッフへ知らせる。保存は済んでいるので、失敗しても保存の失敗とは区別して伝える */
export async function tellStaff(type: 'published' | 'opened', month: string, version?: number) {
  try {
    await useCloud().access.sendNotice(session.current!.facilityId!, type, month, version)
  } catch (e) {
    console.error(e)
    throw new Error('保存は終わりましたが、スタッフに通知できませんでした。案内文をコピーして知らせてください')
  }
}
/** この端末に、前の人への通知が届かないようにしてからログアウトする */
export async function logOut() {
  await disablePush().catch(console.error)
  await signOut(useCloud().auth)
}
export function leaveFacility() {
  localStorage.removeItem('facility')
  session.current = null
}
