import { FirebaseError } from 'firebase/app'
import { onAuthStateChanged, type Auth, type User } from 'firebase/auth'
import { computed, markRaw, shallowReactive } from 'vue'
import { openAccess, type Access, type Membership } from '../data/access.ts'
import { openFirestoreStore } from '../data/firestore.ts'
import { openLocalStore } from '../data/local.ts'
import type { FacilityDoc, Role } from '../data/schema.ts'
import type { FacilityStore } from '../data/store.ts'
import { desktop } from './desktop.ts'
import { connectFirebase, loadConfig, type AppConfig } from './firebase.ts'

export interface Current {
  /** PC版では null */
  facilityId: string | null
  facility: FacilityDoc
  role: Role
  staffId: string | null
  store: FacilityStore
}

export const session = shallowReactive({
  mode: desktop ? ('local' as const) : ('cloud' as const),
  phase: 'loading' as 'loading' | 'signed-out' | 'signed-in' | 'failed',
  error: '',
  user: null as User | null,
  /** null は読み込み中 */
  memberships: null as Membership[] | null,
  current: null as Current | null,
})
export const isPlanner = computed(() => session.current?.role === 'admin' || session.current?.role === 'scheduler')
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
      session.current = {
        facilityId: null, facility: { name: '', suspended: false }, role: 'admin', staffId: null,
        store: markRaw(await openLocalStore(desktop)),
      }
      session.phase = 'signed-in'
      return
    }
    const [{ auth, db }, config] = await Promise.all([connectFirebase(), loadConfig()])
    cloud = { config, auth, access: openAccess(db), open: (fid) => openFirestoreStore(db, fid) }
    let stop = () => {}
    onAuthStateChanged(auth, (user) => {
      stop()
      stop = () => {}
      Object.assign(session, { user, memberships: null, current: null, phase: user ? 'signed-in' : 'signed-out' })
      if (user) stop = cloud!.access.watchMemberships(user.uid, onMemberships, fail)
    })
  } catch (e) {
    fail(e)
  }
}

function fail(e: unknown) {
  session.error = e instanceof Error ? e.message : String(e)
  session.phase = 'failed'
}

function onMemberships(memberships: Membership[]) {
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
    if (!facility || !session.memberships?.includes(m)) return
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
export function leaveFacility() {
  localStorage.removeItem('facility')
  session.current = null
}
