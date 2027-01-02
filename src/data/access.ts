import { FirebaseError } from 'firebase/app'
import type { User } from 'firebase/auth'
import {
  collection, collectionGroup, deleteDoc, doc, getDoc, getDocsFromServer, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { fromFirestore } from './firestore.ts'
import type { GrantDoc } from '../mcp/oauth.ts'
import type { Hook } from '../notify/hooks.ts'
import type { CalendarDoc, FacilityDoc, InviteDoc, JoinRequestDoc, MemberDoc, NoticeDoc, OwnerInviteDoc, WithId } from './schema.ts'
import type { OnError, Unsubscribe } from './store.ts'

const INVITE_DAYS = 14

export interface Membership extends MemberDoc { facilityId: string }

/** 所属・権限・招待の管理。ログインのあるFirebase版だけで使う */
export function openAccess(db: Firestore) {
  const facility = (fid: string) => doc(db, 'facilities', fid)
  const sub = (fid: string, name: string) => collection(db, 'facilities', fid, name)

  return {
    watchMemberships(uid: string, next: (m: Membership[]) => void, error: OnError): Unsubscribe {
      const mine = query(collectionGroup(db, 'members'), where('uid', '==', uid))
      return onSnapshot(mine, { includeMetadataChanges: true }, (s) => {
        // 自分の書き込みは、サーバーで確定する前にも届く。その時点では病院の情報をまだ読めない
        if (s.metadata.hasPendingWrites) return
        next(s.docs.map((d) => ({ ...(d.data() as MemberDoc), facilityId: d.ref.parent.parent!.id })))
      }, error)
    },
    async getFacility(fid: string): Promise<FacilityDoc | null> {
      const d = await getDoc(facility(fid))
      return d.exists() ? (d.data() as FacilityDoc) : null
    },

    // AIとの接続
    setMcp: (fid: string, mcp: boolean) => updateDoc(facility(fid), { mcp }),
    watchGrants(uid: string, next: (g: WithId<GrantDoc>[]) => void, error: OnError): Unsubscribe {
      return onSnapshot(query(collection(db, 'mcpGrants'), where('uid', '==', uid)), (s) =>
        next(s.docs.map((d) => ({ ...fromFirestore<GrantDoc>(d.data()), id: d.id }))), error)
    },
    /** サーバーで消えるまでは一覧に残す。通信が切れているのに「取り消せた」と見せないため、トランザクションで消す */
    deleteGrant: (id: string) => runTransaction(db, async (t) => { t.delete(doc(db, 'mcpGrants', id)) }),

    // カレンダーに登録するURL
    watchCalendars(uid: string, fid: string, next: (tokens: string[]) => void, error: OnError): Unsubscribe {
      return onSnapshot(query(collection(db, 'calendars'), where('uid', '==', uid)), (s) =>
        next(s.docs.filter((d) => (d.data() as CalendarDoc).facilityId === fid).map((d) => d.id)), error)
    },
    /** 前のURLを消して、新しいURLを作る。サーバーで確定する前のURLを見せないよう、トランザクションで行う */
    renewCalendar: (uid: string, fid: string, old: string[]) => runTransaction(db, async (t) => {
      for (const token of old) t.delete(doc(db, 'calendars', token))
      t.set(doc(collection(db, 'calendars')), { uid, facilityId: fid, createdAt: serverTimestamp() })
    }),
    deleteCalendars: (tokens: string[]) => runTransaction(db, async (t) => { for (const token of tokens) t.delete(doc(db, 'calendars', token)) }),

    // お知らせ
    saveDevice: (id: string, uid: string) => setDoc(doc(db, 'devices', id), { uid, updatedAt: serverTimestamp() }),
    deleteDevice: (id: string) => deleteDoc(doc(db, 'devices', id)),
    /** サーバーに、お知らせを送らせる */
    async sendNotice(fid: string, type: 'published' | 'opened' | 'test', month = '', version: number | null = null) {
      const id = type === 'test' ? doc(sub(fid, 'notices')).id : [type, month, version].filter((x) => x !== null).join('_')
      await setDoc(doc(sub(fid, 'notices'), id), { type, month, version, createdAt: serverTimestamp() })
    },
    watchNotices(fid: string, next: (n: WithId<NoticeDoc>[]) => void, error: OnError): Unsubscribe {
      return onSnapshot(query(sub(fid, 'notices'), orderBy('createdAt', 'desc'), limit(10)), (s) =>
        next(s.docs.map((d) => ({ ...fromFirestore<NoticeDoc>(d.data({ serverTimestamps: 'estimate' })), id: d.id }))), error)
    },
    watchHooks(fid: string, next: (h: Hook[]) => void, error: OnError): Unsubscribe {
      return onSnapshot(doc(sub(fid, 'private'), 'notify'), (d) => next((d.data()?.hooks ?? []) as Hook[]), error)
    },
    saveHooks: (fid: string, hooks: Hook[]) => setDoc(doc(sub(fid, 'private'), 'notify'), { hooks }),

    // 最初の管理者
    /** 宛先の違う招待と、登録が済んだ招待は、どちらも読めない。その場合は null */
    async getOwnerInvite(fid: string): Promise<OwnerInviteDoc | null> {
      try {
        const d = await getDoc(doc(db, 'ownerInvites', fid))
        return d.exists() && !d.get('claimedBy') ? d.data() as OwnerInviteDoc : null
      } catch (e) {
        if (e instanceof FirebaseError && e.code === 'permission-denied') return null
        throw e
      }
    },
    async claimOwnership(fid: string, code: string, user: User) {
      const invite = doc(db, 'ownerInvites', fid), batch = writeBatch(db)
      batch.set(doc(sub(fid, 'members'), user.uid), {
        uid: user.uid, role: 'admin', staffId: null, name: user.displayName ?? '', email: user.email ?? '',
      } satisfies MemberDoc)
      batch.update(invite, { code, claimedBy: user.uid })
      try {
        await batch.commit()
      } catch (e) {
        throw e instanceof FirebaseError && e.code === 'permission-denied' ? new Error('リンクが正しくないか、新しいものに替わっています。最後に発行されたリンクを開いてください') : e
      }
      await deleteDoc(invite).catch(console.error) // 残っても、もう使えない
    },

    // 利用者による病院の登録
    /** 受け付けているか。確かめられないときは、案内を出さない */
    canSignUp: () => getDoc(doc(db, 'platform', 'signup')).then((d) => d.get('open') === true, () => false),
    async createFacility(name: string, user: User) {
      const fid = doc(collection(db, 'facilities')).id, batch = writeBatch(db)
      batch.set(facility(fid), { name, suspended: false } satisfies FacilityDoc)
      batch.set(doc(sub(fid, 'members'), user.uid), {
        uid: user.uid, role: 'admin', staffId: null, name: user.displayName ?? '', email: user.email ?? '',
      } satisfies MemberDoc)
      batch.set(doc(db, 'signups', user.uid), { facilityId: fid, createdAt: serverTimestamp() })
      try {
        await batch.commit()
      } catch (e) {
        throw e instanceof FirebaseError && e.code === 'permission-denied' ? new Error('登録できませんでした。1つのアカウントで登録できる病院は1つだけです。受け付けを止めていることもあります') : e
      }
    },

    // 招待と参加申請
    async createInvite(fid: string, facilityName: string): Promise<{ code: string; expiresAt: Date }> {
      const code = doc(sub(fid, 'invites')).id
      const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000)
      await setDoc(doc(sub(fid, 'invites'), code), { facilityName, expiresAt } satisfies InviteDoc)
      return { code, expiresAt }
    },
    watchInvites(fid: string, next: (i: WithId<InviteDoc>[]) => void, error: OnError): Unsubscribe {
      return onSnapshot(sub(fid, 'invites'), (s) =>
        next(s.docs.map((d) => ({ ...fromFirestore<InviteDoc>(d.data()), id: d.id }))), error)
    },
    deleteInvite: (fid: string, code: string) => deleteDoc(doc(sub(fid, 'invites'), code)),
    async getInvite(fid: string, code: string): Promise<InviteDoc | null> {
      const d = await getDoc(doc(sub(fid, 'invites'), code))
      return d.exists() ? fromFirestore<InviteDoc>(d.data()) : null
    },
    async requestToJoin(fid: string, inviteCode: string, user: User, name: string) {
      await setDoc(doc(sub(fid, 'joinRequests'), user.uid), {
        uid: user.uid, name, email: user.email ?? '', inviteCode,
      } satisfies JoinRequestDoc)
    },
    watchMyJoinRequest(fid: string, uid: string, next: (pending: boolean) => void, error: OnError): Unsubscribe {
      return onSnapshot(doc(sub(fid, 'joinRequests'), uid), (d) => next(d.exists()), error)
    },
    watchJoinRequests(fid: string, next: (r: JoinRequestDoc[]) => void, error: OnError): Unsubscribe {
      return onSnapshot(sub(fid, 'joinRequests'), (s) => next(s.docs.map((d) => d.data() as JoinRequestDoc)), error)
    },
    async approve(fid: string, r: JoinRequestDoc, role: MemberDoc['role'], staffId: string | null) {
      const batch = writeBatch(db)
      batch.set(doc(sub(fid, 'members'), r.uid), {
        uid: r.uid, role, staffId, name: r.name, email: r.email,
      } satisfies MemberDoc)
      batch.delete(doc(sub(fid, 'joinRequests'), r.uid))
      await batch.commit()
    },
    reject: (fid: string, uid: string) => deleteDoc(doc(sub(fid, 'joinRequests'), uid)),

    // メンバー
    watchMembers(fid: string, next: (m: MemberDoc[]) => void, error: OnError): Unsubscribe {
      return onSnapshot(sub(fid, 'members'), (s) => next(s.docs.map((d) => d.data() as MemberDoc)), error)
    },
    updateMember: (fid: string, uid: string, change: Partial<Pick<MemberDoc, 'role' | 'staffId'>>) =>
      updateDoc(doc(sub(fid, 'members'), uid), change),
    listMembers: async (fid: string) => (await getDocsFromServer(sub(fid, 'members'))).docs.map((d) => d.data() as MemberDoc),
    removeMember: (fid: string, uid: string) => deleteDoc(doc(sub(fid, 'members'), uid)),
  }
}
export type Access = ReturnType<typeof openAccess>
