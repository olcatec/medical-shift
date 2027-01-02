// 別のアプリも使うプロジェクトでの入口。相手の関数を上書きしないよう、名前を変える（scripts/lib/shared.ts の sharedName）
import './start.ts'
export { calendar as shiftCalendar } from '../calendar/function.ts'
export { notify as shiftNotify, notifyDeadline as shiftNotifyDeadline } from '../notify/function.ts'
