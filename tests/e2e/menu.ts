import type { Page } from 'playwright'

/** 「スタッフ」にまとめた画面を開く */
export async function openStaff(page: Page, tab: '名簿' | '習熟度' | '相性') {
  await page.getByRole('link', { name: 'スタッフ', exact: true }).click()
  await page.getByRole('navigation', { name: 'スタッフの切り替え' }).getByRole('link', { name: tab }).click()
}
/** 「設定」にまとめた画面を開く */
export async function openSettings(page: Page, tab: 'メンバーと招待' | '通知' | 'データ' | 'AIとの接続') {
  await page.getByRole('link', { name: /^設定/ }).click()
  await page.getByRole('navigation', { name: '設定の切り替え' }).getByRole('link', { name: tab }).click()
}
