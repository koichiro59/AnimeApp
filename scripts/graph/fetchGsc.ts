/**
 * Google Search Console (GSC) 取得モジュール（OAuth方式）
 *
 * Search Analytics API からページ単位の clicks/impressions/ctr/position を取得する。
 * North Star(=organic clicks) の測定と、「表示回数×孤立」の優先度スコアに使う。
 *
 * ※ インデックス状況のURL単位取得(URL Inspection API)は 2000件/日 の制限が厳しいため
 *   MVPでは使わない。「表示回数のあるページ=検索に出ている=実質インデックス済」を代理とする。
 *
 * 認証は gscClient.ts（OAuth / 保存済み refresh_token）を使う。
 * 事前に `npx tsx scripts/graph/gscAuth.ts` で一度だけ同意しておくこと。
 *
 * 環境変数（.env.local）:
 *   GSC_SITE_URL   プロパティ識別子。未設定なら sc-domain → URLプレフィックスの順に自動判定
 *                    ドメインプロパティ        : sc-domain:aniref.net
 *                    URLプレフィックスプロパティ: https://aniref.net/
 *
 * 単体テスト:
 *   npx tsx scripts/graph/fetchGsc.ts            → 直近28日の合計と上位ページを表示
 */
import * as dotenv from 'dotenv'
import type { OAuth2Client } from 'google-auth-library'
import { makeAuthedClient } from './gscClient'

dotenv.config({ path: '.env.local' })

const SITE_CANDIDATES = ['sc-domain:aniref.net', 'https://aniref.net/']

export type GscRow = {
  url: string
  clicks: number
  impressions: number
  ctr: number
  position: number
}

export type GscResult = {
  siteUrl: string
  startDate: string
  endDate: string
  totals: { clicks: number; impressions: number }
  rows: GscRow[]
  /** ページURL → ノードID（char:ID / anime:ID / year:YYYY / "/"）に正規化した行 */
  byNode: Map<string, GscRow>
}

// GSCは2〜3日遅延。endDate=今日-3, startDate=endDate-(days-1)
const dateRange = (days: number) => {
  const d = (offset: number) => {
    const t = new Date()
    t.setUTCDate(t.getUTCDate() - offset)
    return t.toISOString().slice(0, 10)
  }
  return { startDate: d(3 + days - 1), endDate: d(3) }
}

// ページURL → グラフのノードID
export const nodeIdFromUrl = (url: string): string | null => {
  let p: string
  try {
    p = new URL(url).pathname
  } catch {
    return null
  }
  if (p === '/' || p === '') return '/'
  if (p === '/animes' || p === '/animes/') return '/animes'
  if (p === '/characters' || p === '/characters/') return '/characters'
  const m = p.match(/^\/(character|anime|animes\/year)\/([^/]+)\/?$/)
  if (!m) return null
  const [, kind, id] = m
  if (kind === 'character') return `char:${id}`
  if (kind === 'anime') return `anime:${id}`
  if (kind === 'animes/year') return `year:${id}`
  return null
}

// searchAnalytics を全行ページングして取得（1リクエスト最大25000行）
async function queryAll(client: OAuth2Client, siteUrl: string, startDate: string, endDate: string): Promise<GscRow[]> {
  const endpoint = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`
  const ROW_LIMIT = 25000
  const rows: GscRow[] = []
  let startRow = 0
  while (true) {
    const res = await client.request<{
      rows?: { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }[]
    }>({
      url: endpoint,
      method: 'POST',
      data: { startDate, endDate, dimensions: ['page'], rowLimit: ROW_LIMIT, startRow },
    })
    const batch = res.data.rows ?? []
    for (const r of batch) {
      rows.push({ url: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })
    }
    if (batch.length < ROW_LIMIT) break
    startRow += ROW_LIMIT
  }
  return rows
}

// GSC_SITE_URL 指定があればそれを、なければ候補を順に試して成功したものを使う
async function resolveSiteUrl(
  client: OAuth2Client,
  startDate: string,
  endDate: string,
): Promise<{ siteUrl: string; rows: GscRow[] }> {
  if (process.env.GSC_SITE_URL) {
    const siteUrl = process.env.GSC_SITE_URL
    return { siteUrl, rows: await queryAll(client, siteUrl, startDate, endDate) }
  }
  let lastErr: unknown
  for (const siteUrl of SITE_CANDIDATES) {
    try {
      return { siteUrl, rows: await queryAll(client, siteUrl, startDate, endDate) }
    } catch (e) {
      lastErr = e
    }
  }
  throw new Error(
    `GSCプロパティを特定できませんでした（${SITE_CANDIDATES.join(' / ')} を試行）。\n` +
      '認証アカウントがそのプロパティのオーナー/権限を持つか、GSC_SITE_URL の指定を確認してください。\n' +
      `詳細: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`,
  )
}

export async function fetchGsc(days: number = 28): Promise<GscResult> {
  const { startDate, endDate } = dateRange(days)
  const client = makeAuthedClient()
  const { siteUrl, rows } = await resolveSiteUrl(client, startDate, endDate)

  const byNode = new Map<string, GscRow>()
  for (const r of rows) {
    const node = nodeIdFromUrl(r.url)
    if (node) byNode.set(node, r)
  }
  const totals = rows.reduce(
    (acc, r) => ({ clicks: acc.clicks + r.clicks, impressions: acc.impressions + r.impressions }),
    { clicks: 0, impressions: 0 },
  )
  return { siteUrl, startDate, endDate, totals, rows, byNode }
}

// ---- CLI（単体テスト） ----
async function main() {
  console.log('📡 GSC取得テスト（OAuth）')
  const r = await fetchGsc(28)
  console.log(`   プロパティ: ${r.siteUrl}`)
  console.log(`   期間      : ${r.startDate} 〜 ${r.endDate}`)
  console.log(`   取得ページ: ${r.rows.length}`)
  console.log(`   合計クリック: ${r.totals.clicks}  合計表示: ${r.totals.impressions}`)
  console.log('\n🔝 表示回数の多いページ 上位15:')
  for (const row of [...r.rows].sort((a, b) => b.impressions - a.impressions).slice(0, 15)) {
    console.log(`   impr=${row.impressions}  clicks=${row.clicks}  pos=${row.position.toFixed(1)}  ${row.url}`)
  }
}

if (process.argv[1]?.endsWith('fetchGsc.ts')) {
  main().catch((e) => {
    console.error('❌ 失敗:', e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
