/** Vueのリアクティブなオブジェクトも、ただのデータとして複製する */
export function plain<T>(v: T): T {
  if (v instanceof Date) return new Date(v) as T
  if (Array.isArray(v)) return v.map(plain) as T
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, plain(x)])) as T
  }
  return v
}
