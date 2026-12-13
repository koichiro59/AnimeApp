/**
 * グラフエンジニアリング継続改善システム - MVPエンジン
 *
 * サイトを「ノード=ページ / エッジ=クロール可能な内部リンク」の有向グラフとして
 * DBから再構築し、ホームから辿り着けない孤立ノードを検出する。
 * 外部クローラは使わず、Next.jsのサーバー描画リンク規則をコード側で再現する。
 *
 * 設計書: docs/graph-engineering-improvement.md
 *
 * 使い方:
 *   npx tsx scripts/graph/buildGraph.ts            → レポートを標準出力（GSC連携は自動／鍵が無ければスキップ）
 *   npx tsx scripts/graph/buildGraph.ts --json     → scripts/graph/out/snapshot-YYYY-MM-DD.json も出力
 *   npx tsx scripts/graph/buildGraph.ts --top 50   → 孤立ノード上位の表示件数(既定20)
 *   npx tsx scripts/graph/buildGraph.ts --no-gsc   → GSC連携を無効化
 */
import * as fs from 'fs'
import * as path from 'path'
import * as dotenv from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { fetchGsc, type GscResult } from './fetchGsc'

dotenv.config({ path: '.env.local' })

const supabase = createClient(
  (process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL)!,
  (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY)!,
)

const USE_GSC = !process.argv.includes('--no-gsc')
const TOP_N = (() => {
  const i = process.argv.indexOf('--top')
  return i >= 0 ? Number(process.argv[i + 1]) || 20 : 20
})()
const WRITE_JSON = process.argv.includes('--json')

// ---- データ型 ----
type AnimeRow = {
  anime_id: string
  is_hidden: boolean | null
  broadcast_season: string | null
  popularity: number | null
  title: string | null
}
type CharRow = {
  character_id: string
  anime_id: string | null
  anilist_id: number | null
  favourites: number | null
  description: string | null
  voice_actor: string | null
  age: number | null
  height: number | null
  birthday: string | null
  tags: string[] | null
  name: string | null
}

// ページ側 hasRichData と同条件（インデックス対象=情報量のあるページ）
const isRich = (c: CharRow): boolean =>
  !!c.description || !!c.voice_actor || c.age != null || c.height != null || !!c.birthday || (c.tags?.length ?? 0) >= 1

// ---- DB全件取得（db.tsと同じページング方式） ----
async function fetchAll<T>(table: string, columns: string): Promise<T[]> {
  const out: T[] = []
  const PAGE = 1000
  let from = 0
  while (true) {
    const { data, error } = await supabase.from(table).select(columns).range(from, from + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < PAGE) break
    from += PAGE
  }
  return out
}

const yearOf = (season: string | null): string | null => season?.match(/^(\d{4})/)?.[1] ?? null

// ---- グラフ構築 ----
// ノードID規約: "/" | "/animes" | "/characters" | "year:YYYY" | "anime:ID" | "char:ID"
function buildGraph(animes: AnimeRow[], chars: CharRow[]) {
  const adj = new Map<string, Set<string>>()
  const addEdge = (from: string, to: string) => {
    let s = adj.get(from)
    if (!s) adj.set(from, (s = new Set()))
    s.add(to)
  }

  const visibleAnimes = animes.filter((a) => a.is_hidden !== true)
  const animeById = new Map(visibleAnimes.map((a) => [a.anime_id, a]))

  // 年別ハブに載る年の集合（/animes から全ハブへリンク）
  const years = new Set<string>()
  for (const a of visibleAnimes) {
    const y = yearOf(a.broadcast_season)
    if (y) years.add(y)
  }

  // ホーム → 一覧ページ + 注目アニメ(人気上位12・ホームのピックアップ相当)
  addEdge('/', '/animes')
  addEdge('/', '/characters')
  const featured = [...visibleAnimes]
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .slice(0, 12)
  for (const a of featured) addEdge('/', `anime:${a.anime_id}`)

  // /animes → 全年別ハブ
  for (const y of years) addEdge('/animes', `year:${y}`)

  // 年別ハブ → その年の全アニメ（+ ハブ相互リンク）
  const animesByYear = new Map<string, AnimeRow[]>()
  for (const a of visibleAnimes) {
    const y = yearOf(a.broadcast_season)
    if (!y) continue
    ;(animesByYear.get(y) ?? animesByYear.set(y, []).get(y)!).push(a)
  }
  for (const y of years) {
    for (const a of animesByYear.get(y) ?? []) addEdge(`year:${y}`, `anime:${a.anime_id}`)
    for (const y2 of years) if (y2 !== y) addEdge(`year:${y}`, `year:${y2}`)
  }

  // アニメ → そのアニメの全キャラ
  const charsByAnime = new Map<string, CharRow[]>()
  for (const c of chars) {
    if (!c.anime_id) continue
    ;(charsByAnime.get(c.anime_id) ?? charsByAnime.set(c.anime_id, []).get(c.anime_id)!).push(c)
  }
  for (const a of visibleAnimes) {
    for (const c of charsByAnime.get(a.anime_id) ?? []) addEdge(`anime:${a.anime_id}`, `char:${c.character_id}`)
  }

  // キャラ → 登場作品 + 同作品の兄弟キャラ最大12件（character/[id] の siblings 相当）
  for (const c of chars) {
    if (!c.anime_id || !animeById.has(c.anime_id)) continue
    addEdge(`char:${c.character_id}`, `anime:${c.anime_id}`)
    const siblings = (charsByAnime.get(c.anime_id) ?? []).filter((s) => s.character_id !== c.character_id).slice(0, 12)
    for (const s of siblings) addEdge(`char:${c.character_id}`, `char:${s.character_id}`)
  }

  return { adj, visibleAnimes, animeById, years }
}

// ---- 到達性・深度（ホーム起点のBFS） ----
function bfs(adj: Map<string, Set<string>>) {
  const depth = new Map<string, number>()
  const queue: string[] = ['/']
  depth.set('/', 0)
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i]
    const d = depth.get(node)!
    for (const next of adj.get(node) ?? []) {
      if (!depth.has(next)) {
        depth.set(next, d + 1)
        queue.push(next)
      }
    }
  }
  return depth
}

async function main() {
  console.log('📥 DBからノードデータを取得中...')
  const [animes, chars] = await Promise.all([
    fetchAll<AnimeRow>('animes', 'anime_id, is_hidden, broadcast_season, popularity, title'),
    fetchAll<CharRow>(
      'characters',
      'character_id, anime_id, anilist_id, favourites, description, voice_actor, age, height, birthday, tags, name',
    ),
  ])
  console.log(`   animes=${animes.length}  characters=${chars.length}`)

  const { adj, visibleAnimes, animeById } = buildGraph(animes, chars)
  const depth = bfs(adj)
  const reachable = (id: string) => depth.has(id)

  // --- アニメ指標 ---
  const orphanAnimes = visibleAnimes.filter((a) => !reachable(`anime:${a.anime_id}`))

  // --- キャラ指標（インデックス対象=richのみを本命に） ---
  const richChars = chars.filter(isRich)
  const orphanRichChars = richChars.filter((c) => !reachable(`char:${c.character_id}`))

  // 孤立キャラの理由分類
  const reasonOf = (c: CharRow): string => {
    if (!c.anime_id) return 'anime_id が null'
    const a = animeById.get(c.anime_id)
    if (!a) return '作品が非公開 or 存在しない'
    if (!reachable(`anime:${a.anime_id}`)) return '作品が孤立（年別ハブ未到達）'
    return '不明'
  }

  // --- クロール深度（到達キャラのみ） ---
  const reachableRichDepths = richChars
    .map((c) => depth.get(`char:${c.character_id}`))
    .filter((d): d is number => d != null)
  const avgDepth =
    reachableRichDepths.length > 0
      ? reachableRichDepths.reduce((s, d) => s + d, 0) / reachableRichDepths.length
      : 0

  const indexRate = richChars.length > 0 ? (richChars.length - orphanRichChars.length) / richChars.length : 1

  // ---- GSC連携（North Star計測 + 検索露出のあるページ抽出） ----
  let gsc: GscResult | null = null
  if (USE_GSC) {
    try {
      gsc = await fetchGsc(28)
    } catch (e) {
      console.log(`（GSC連携スキップ: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}）`)
    }
  }

  // ---- レポート ----
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`
  console.log('\n================ グラフ指標サマリー ================')
  console.log(`公開アニメ            : ${visibleAnimes.length}`)
  console.log(`  うち孤立(未到達)    : ${orphanAnimes.length}`)
  console.log(`インデックス対象キャラ: ${richChars.length}  (全キャラ ${chars.length})`)
  console.log(`  うち孤立(未到達)    : ${orphanRichChars.length}`)
  console.log(`到達率(index_rate代理): ${pct(indexRate)}`)
  console.log(`平均クロール深度      : ${avgDepth.toFixed(2)}`)
  if (gsc) {
    console.log(`--- GSC (${gsc.startDate}〜${gsc.endDate}) ---`)
    console.log(`North Star クリック   : ${gsc.totals.clicks}`)
    console.log(`合計表示回数          : ${gsc.totals.impressions}`)
    console.log(`検索露出ページ数      : ${gsc.rows.length}  (インデックス対象 ${richChars.length} 中)`)
  }
  console.log('===================================================\n')

  if (orphanAnimes.length > 0) {
    console.log(`🔸 孤立アニメ 上位${Math.min(TOP_N, orphanAnimes.length)}件（放送時期が年として解釈できず年別ハブに載らない）`)
    for (const a of orphanAnimes
      .sort((x, y) => (y.popularity ?? 0) - (x.popularity ?? 0))
      .slice(0, TOP_N)) {
      console.log(`   anime:${a.anime_id}  pop=${a.popularity ?? 0}  season="${a.broadcast_season ?? ''}"  ${a.title ?? ''}`)
    }
    console.log('')
  }

  if (orphanRichChars.length > 0) {
    console.log(`🔸 孤立キャラ(rich) 上位${Math.min(TOP_N, orphanRichChars.length)}件（人気順）`)
    for (const c of orphanRichChars
      .sort((x, y) => (y.favourites ?? 0) - (x.favourites ?? 0))
      .slice(0, TOP_N)) {
      console.log(`   char:${c.character_id}  fav=${c.favourites ?? 0}  理由=${reasonOf(c)}  ${c.name ?? ''}`)
    }
    console.log('')
  }

  // 検索露出(表示回数>0)のあるページ。孤立/深度を併記し「需要はあるのに弱い」ページを可視化する。
  let demand: { node: string; impressions: number; clicks: number; position: number; orphan: boolean; depth: number | null }[] = []
  if (gsc) {
    demand = [...gsc.byNode.entries()]
      .filter(([, r]) => r.impressions > 0)
      .map(([node, r]) => ({
        node,
        impressions: r.impressions,
        clicks: r.clicks,
        position: r.position,
        orphan: !reachable(node),
        depth: depth.get(node) ?? null,
      }))
      .sort((a, b) => b.impressions - a.impressions)
    console.log(`🔹 検索露出のあるページ ${demand.length}件（表示回数順・上位${Math.min(TOP_N, demand.length)}）`)
    for (const d of demand.slice(0, TOP_N)) {
      const flag = d.orphan ? '⚠孤立' : `深度${d.depth}`
      console.log(`   ${d.node}  impr=${d.impressions} clicks=${d.clicks} pos=${d.position.toFixed(1)}  ${flag}`)
    }
    console.log('')
  }

  if (WRITE_JSON) {
    const outDir = path.join('scripts', 'graph', 'out')
    fs.mkdirSync(outDir, { recursive: true })
    const date = new Date().toISOString().slice(0, 10)
    const snapshot = {
      capturedAt: new Date().toISOString(),
      metrics: {
        visible_animes: visibleAnimes.length,
        orphan_animes: orphanAnimes.length,
        indexable_chars: richChars.length,
        total_chars: chars.length,
        orphan_indexable_chars: orphanRichChars.length,
        index_rate: Number(indexRate.toFixed(4)),
        avg_click_depth: Number(avgDepth.toFixed(2)),
        // North Star(=PV代理): GSC期間クリック。前日/前週diffはスナップショット間で比較する。
        gsc_clicks: gsc?.totals.clicks ?? null,
        gsc_impressions: gsc?.totals.impressions ?? null,
        gsc_exposed_pages: gsc?.rows.length ?? null,
        gsc_period: gsc ? `${gsc.startDate}〜${gsc.endDate}` : null,
      },
      orphanAnimes: orphanAnimes.map((a) => ({ id: a.anime_id, popularity: a.popularity, season: a.broadcast_season, title: a.title })),
      orphanChars: orphanRichChars.map((c) => ({ id: c.character_id, favourites: c.favourites, reason: reasonOf(c), name: c.name })),
      exposedPages: demand,
    }
    const file = path.join(outDir, `snapshot-${date}.json`)
    fs.writeFileSync(file, JSON.stringify(snapshot, null, 2))
    console.log(`💾 スナップショットを書き出しました: ${file}`)
  }
}

main().catch((e) => {
  console.error('❌ 失敗:', e)
  process.exit(1)
})
