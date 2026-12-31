import type { User } from 'firebase/auth'
import { shallowReactive } from 'vue'
import { desktop } from './desktop.ts'
import { useCloud } from './session.ts'

/**
 * この端末でお知らせを受け取る。
 * on: 受け取る / off: まだ許可していない / denied: ブラウザで拒否している / ios: ホーム画面に追加すると使える / none: 使えない
 */
export const push = shallowReactive({ state: 'none' as 'on' | 'off' | 'denied' | 'ios' | 'none', /** ホーム画面などに追加できるとき */ install: null as (() => Promise<unknown>) | null })

/** 受け取ると決めた人。同じ端末に別の人がログインしても、引き継がない */
const KEY = 'push'
/** 登録番号。通信できずに登録を確かめられなかったときも消せるよう、残しておく */
const DEVICE = 'push-device'

if (!desktop) {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    push.install = async () => { push.install = null; await (e as Event & { prompt(): Promise<unknown> }).prompt() }
  })
  addEventListener('appinstalled', () => { push.install = null })
}

export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1)
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function connect(user: User) {
  const { auth, access, config } = useCloud()
  const [{ getMessaging, onRegistered, register }, serviceWorkerRegistration] = await Promise.all([
    import('firebase/messaging'), navigator.serviceWorker.register('/sw.js')])
  const messaging = getMessaging(auth.app)
  let saving: Promise<void> | undefined
  // 登録番号は、あとから変わることがある
  onRegistered(messaging, (id) => {
    if (auth.currentUser?.uid !== user.uid) return
    localStorage.setItem(DEVICE, id)
    saving = access.saveDevice(id, user.uid)
    saving.catch(console.error)
  })
  await register(messaging, { vapidKey: config.notify!.vapidKey, serviceWorkerRegistration })
  await saving
  push.state = 'on'
}

/** ログインのたびに呼ぶ。受け取ると決めた端末では、登録を新しくする */
export async function resumePush(user: User) {
  if (!useCloud().config.notify) return
  if (!supported()) { push.state = isIos() ? 'ios' : 'none'; return }
  push.state = Notification.permission === 'denied' ? 'denied' : 'off'
  if (Notification.permission === 'granted' && localStorage.getItem(KEY) === user.uid) await connect(user).catch(console.error)
}
export async function enablePush(user: User) {
  const permission = await Notification.requestPermission()
  if (permission === 'denied') push.state = 'denied'
  if (permission !== 'granted') return
  await connect(user)
  localStorage.setItem(KEY, user.uid)
}
/** 受け取りをやめる。ログアウトの前にも呼ぶ。通信できなくても、この端末の登録は消す */
export async function disablePush() {
  const id = localStorage.getItem(DEVICE)
  localStorage.removeItem(KEY)
  localStorage.removeItem(DEVICE)
  if (!id) return
  push.state = 'off'
  const { getMessaging, unregister } = await import('firebase/messaging')
  const { auth, access } = useCloud()
  const work = Promise.allSettled([access.deleteDevice(id), unregister(getMessaging(auth.app))])
  await Promise.race([work, new Promise((r) => setTimeout(r, 5000))])
}
