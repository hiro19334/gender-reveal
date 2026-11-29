import LZString from 'lz-string'
import { SCHEMA_VERSION, defaultConfig, normalizeConfig, type RevealConfig } from './config'

// URLに入れるのは、既定値から変えた項目だけ（LINEで途切れないように短くする）。
// 省いた項目は開くときに defaultConfig() で補うので、既定値を変えると配布済みURLの中身も変わる。
// 変えたい場合は SCHEMA_VERSION を上げて、以前の既定値を残すこと。
//
// 形式： '~' ＋ 圧縮してから文字をずらした本文。'~' で始まらないものは以前の形式として読む。
const PREFIX = '~'

// lz-string の出力で使う文字と、URLに出す文字（+ と $ はリンクが途切れやすいので置き換える）
const LZ_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$'
const URL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-~'

// URLを見ただけで答えが分からない程度の軽い難読化（解析すれば読める。ネタバレ防止用）
const KEY = [0x5a, 0x13, 0xc7, 0x2e, 0x91, 0x6b]

/** 圧縮の後で文字をずらす。長さが変わらないので、圧縮の効きを落とさない */
const shift = (s: string, from: string, to: string, sign: 1 | -1) => {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const n = from.indexOf(s[i])
    if (n < 0) throw new Error('invalid char')
    out += to[(n + sign * KEY[i % KEY.length] + 65 * 4) % 65]
  }
  return out
}

/** 以前の形式（圧縮の前にXORをかけていた） */
const xor = (s: string) => {
  let out = ''
  for (let i = 0; i < s.length; i++) out += String.fromCharCode(s.charCodeAt(i) ^ KEY[i % KEY.length])
  return out
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** base と違う項目だけを取り出す。同じなら undefined（配列はまるごと比べる） */
function diff(value: unknown, base: unknown): unknown {
  if (JSON.stringify(value) === JSON.stringify(base)) return undefined
  if (!isObject(value) || !isObject(base)) return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, diff(v, base[k])]).filter(([, v]) => v !== undefined))
}

export function encodeConfig(config: RevealConfig): string {
  const changed = diff(config, defaultConfig()) as Record<string, unknown> | undefined
  // 答えは常に入れる（省くと、URLの長さから答えを推測しやすくなる）
  const json = JSON.stringify({ ...changed, v: config.v, answer: config.answer })
  return PREFIX + shift(LZString.compressToEncodedURIComponent(json), LZ_CHARS, URL_CHARS, 1)
}

export type DecodeResult =
  | { ok: true; config: RevealConfig }
  | { ok: false; reason: 'invalid' | 'newer' }

/** 正規の最大構成（絵本6ページ・文言最大）でもURLの本文は約2,000文字。それを超える入力は展開爆弾とみなす */
export const MAX_DATA_LENGTH = 4000

export function decodeConfig(data: string): DecodeResult {
  if (data.length > MAX_DATA_LENGTH) return { ok: false, reason: 'invalid' }
  try {
    const short = data.startsWith(PREFIX)
    const raw = LZString.decompressFromEncodedURIComponent(short ? shift(data.slice(1), URL_CHARS, LZ_CHARS, -1) : data)
    if (!raw) return { ok: false, reason: 'invalid' }
    const parsed = JSON.parse(short ? raw : xor(raw)) as { v?: unknown }
    if (typeof parsed.v === 'number' && parsed.v > SCHEMA_VERSION) return { ok: false, reason: 'newer' }
    return { ok: true, config: normalizeConfig(parsed) }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}
