import { supabase } from './supabase'
import { isIndexableCharacter } from './indexPolicy'
import type { Anime } from '@/types/anime'
import type { Character } from '@/types/character'

const roleRank = (role: Character['role']): number => {
  if (role === 'SUPPORTING') return 2
  if (role === 'BACKGROUND') return 3
  return 1
}

const sortCharacters = (characters: Character[]): Character[] =>
  [...characters].sort((a, b) => {
    const roleDiff = roleRank(a.role) - roleRank(b.role)
    if (roleDiff !== 0) return roleDiff
    const favDiff = (b.favourites ?? 0) - (a.favourites ?? 0)
    if (favDiff !== 0) return favDiff
    return a.character_id.localeCompare(b.character_id)
  })

export const fetchGenres = async (): Promise<string[]> => {
  const { data, error } = await supabase.from('genres').select('name').order('name')
  if (error) throw error
  return (data ?? []).map((g: { name: string }) => g.name)
}

export const fetchAnimes = async (
  page: number = 1,
  perPage: number = 20,
  searchQuery: string = '',
  genreFilters: string[] = [],
  yearFilter: string = '',
): Promise<{ animes: Anime[]; total: number }> => {
  const from = (page - 1) * perPage
  const to = from + perPage - 1

  let filteredAnimeIds: string[] | null = null
  if (genreFilters.length > 0) {
    const { data: genreRows, error: gErr } = await supabase
      .from('genres').select('genre_id').in('name', genreFilters)
    if (gErr) throw gErr
    const genreIds = (genreRows ?? []).map((g: { genre_id: number }) => g.genre_id)
    if (genreIds.length === 0) return { animes: [], total: 0 }

    const { data: agRows, error: agErr } = await supabase
      .from('anime_genres').select('anime_id').in('genre_id', genreIds)
    if (agErr) throw agErr
    filteredAnimeIds = [...new Set((agRows ?? []).map((ag: { anime_id: string }) => ag.anime_id))]
    if (filteredAnimeIds.length === 0) return { animes: [], total: 0 }
  }

  let query = supabase
    .from('animes')
    .select('*, anime_genres(genres(name))', { count: 'exact' })
    .eq('is_hidden', false)
    .order('popularity', { ascending: false, nullsFirst: false })

  if (searchQuery) query = query.ilike('title', `%${searchQuery}%`)
  if (yearFilter) query = query.ilike('broadcast_season', `${yearFilter}%`)
  if (filteredAnimeIds !== null) query = query.in('anime_id', filteredAnimeIds)

  const { data, error, count } = await query.range(from, to)
  if (error) throw error

  const animes = (data ?? []).map((anime: Record<string, unknown>) => ({
    ...anime,
    genres: ((anime.anime_genres as { genres?: { name: string } }[]) ?? [])
      .map((ag) => ag.genres?.name)
      .filter(Boolean),
  }))

  return { animes: animes as Anime[], total: count ?? 0 }
}

// 年別ハブ用: broadcast_season の先頭4桁から年ごとの作品数を集計する。
// クロール可能な内部リンクの入口（/animes → /animes/year/YYYY）を作るためのデータ。
export type AnimeYear = { year: string; count: number }

export const fetchAnimeYears = async (): Promise<AnimeYear[]> => {
  const counts = new Map<string, number>()
  const PAGE = 1000
  let from = 0
  while (true) {
    const { data, error } = await supabase
      .from('animes').select('broadcast_season').eq('is_hidden', false).range(from, from + PAGE - 1)
    if (error) throw error
    for (const row of (data ?? []) as { broadcast_season: string | null }[]) {
      const m = row.broadcast_season?.match(/^(\d{4})/)
      if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1)
    }
    if ((data ?? []).length < PAGE) break
    from += PAGE
  }
  return [...counts.entries()]
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => b.year.localeCompare(a.year))
}

// 年別ハブ用: その年の全アニメをリンク生成に必要な最小列で全件取得する（ページング無し）。
type AnimeListItem = Pick<Anime, 'anime_id' | 'title' | 'image_url' | 'broadcast_season'>

export const fetchAnimesByYear = async (year: string): Promise<AnimeListItem[]> => {
  const results: AnimeListItem[] = []
  const PAGE = 1000
  let from = 0
  while (true) {
    const { data, error } = await supabase
      .from('animes')
      .select('anime_id, title, image_url, broadcast_season')
      .eq('is_hidden', false)
      .ilike('broadcast_season', `${year}%`)
      .order('popularity', { ascending: false, nullsFirst: false })
      .range(from, from + PAGE - 1)
    if (error) throw error
    results.push(...((data ?? []) as AnimeListItem[]))
    if ((data ?? []).length < PAGE) break
    from += PAGE
  }
  return results
}

export const fetchAnimeById = async (animeId: string): Promise<Anime | null> => {
  const { data, error } = await supabase
    .from('animes')
    .select('*, anime_genres(genres(name))')
    .eq('anime_id', animeId)
    .single()
  if (error) return null

  return {
    ...data,
    genres: data.anime_genres.map((ag: { genres: { name: string } }) => ag.genres.name),
  } as Anime
}

export const fetchAllAnimeIds = async (): Promise<string[]> => {
  // Supabaseは1リクエスト最大1000件。公開作品は1000件を超えるため必ずページングする。
  const results: string[] = []
  const PAGE = 1000
  let from = 0
  while (true) {
    const { data, error } = await supabase
      .from('animes').select('anime_id').eq('is_hidden', false).order('anime_id').range(from, from + PAGE - 1)
    if (error) throw error
    results.push(...(data ?? []).map((a: { anime_id: string }) => a.anime_id))
    if ((data ?? []).length < PAGE) break
    from += PAGE
  }
  return results
}

export const fetchCharactersPreview = async (animeId: string, limit: number = 3): Promise<Character[]> => {
  const { data, error } = await supabase
    .from('characters').select('*').eq('anime_id', animeId)
  if (error) throw error
  return sortCharacters(data as Character[]).slice(0, limit)
}

export const fetchCharactersByAnimeId = async (animeId: string): Promise<Character[]> => {
  const { data, error } = await supabase
    .from('characters').select('*').eq('anime_id', animeId)
  // ビルド/ISR中の一時的なSupabaseエラーでページ生成ごと失敗させない（空扱いで継続）
  if (error) return []
  return sortCharacters(data as Character[])
}

export const fetchCharacterById = async (characterId: string): Promise<Character | null> => {
  const { data, error } = await supabase
    .from('characters').select('*').eq('character_id', characterId).single()
  if (error) return null
  return data as Character
}

// canonical選定・noindex判定で参照する最小フィールド
type CanonRow = {
  character_id: string
  anime_id: string | null
  favourites: number | null
  description: string | null
  voice_actor: string | null
  age: number | null
  height: number | null
  birthday: string | null
  tags: string[] | null
}
const CANON_COLS = 'character_id, anime_id, anilist_id, favourites, description, voice_actor, age, height, birthday, tags'

// 公開作品(is_hidden=false)の anime_id 集合。非公開作品のキャラをサイトマップ/canonicalから除外するのに使う。
const fetchVisibleAnimeIdSet = async (): Promise<Set<string>> => new Set(await fetchAllAnimeIds())

// 指定キャラ行のうち、公開作品に属する行だけ返す（該当作品の is_hidden を小さなクエリで確認）
const filterVisibleAnimeRows = async <T extends { anime_id: string | null }>(rows: T[]): Promise<T[]> => {
  const animeIds = [...new Set(rows.map((r) => r.anime_id).filter((x): x is string => !!x))]
  if (animeIds.length === 0) return []
  const { data, error } = await supabase
    .from('animes').select('anime_id').eq('is_hidden', false).in('anime_id', animeIds)
  if (error) return rows // 取得失敗時は現状維持（除外しない）
  const visible = new Set((data ?? []).map((a: { anime_id: string }) => a.anime_id))
  return rows.filter((r) => r.anime_id != null && visible.has(r.anime_id))
}

// 重複キャラ群から正規ページを決める。インデックス対象(indexPolicy)を最優先し、
// その中で人気(favourites)降順→id昇順。canonicalがnoindexページを指す矛盾を防ぐ。
const pickCanonical = (rows: CanonRow[]): string =>
  [...rows].sort((a, b) => {
    const r = Number(isIndexableCharacter(b)) - Number(isIndexableCharacter(a))
    if (r !== 0) return r
    const f = (b.favourites ?? 0) - (a.favourites ?? 0)
    if (f !== 0) return f
    return a.character_id.localeCompare(b.character_id)
  })[0].character_id

export type CharacterIndexing = { canonicalId: string; indexable: boolean }

// キャラページの canonical と index 可否を決める。サイトマップ(fetchIndexableCharacterIds)と同じ基準。
//  - 同じ anilist_id の重複キャラは、公開作品の行から選んだ正規ページ1件に集約する
//  - 正規ページが基準を満たす群は canonical で集約し、noindex は付けない（両者の併用は矛盾した信号になる）
//  - 基準を満たさない群・非公開作品のキャラは noindex
export const fetchCharacterIndexing = async (
  character: Character,
  animeIsVisible: boolean,
): Promise<CharacterIndexing> => {
  const self = { canonicalId: character.character_id, indexable: animeIsVisible && isIndexableCharacter(character) }
  if (!animeIsVisible || character.anilist_id == null) return self

  const { data, error } = await supabase
    .from('characters').select(CANON_COLS).eq('anilist_id', character.anilist_id)
  if (error || !data) return self
  const visible = await filterVisibleAnimeRows(data as CanonRow[])
  if (visible.length === 0) return self

  const canonicalId = pickCanonical(visible)
  const indexable = visible.some(isIndexableCharacter)
  return indexable ? { canonicalId, indexable } : { canonicalId: character.character_id, indexable }
}

export const fetchAllCharacterIds = async (): Promise<string[]> => {
  const results: string[] = []
  const PAGE = 1000
  let from = 0
  while (true) {
    const { data, error } = await supabase
      .from('characters').select('character_id').range(from, from + PAGE - 1)
    if (error) throw error
    results.push(...(data ?? []).map((c: { character_id: string }) => c.character_id))
    if ((data ?? []).length < PAGE) break
    from += PAGE
  }
  return results
}

// サイトマップに載せるキャラID。ページ側の noindex 判定・canonical と完全に揃える:
//  - indexPolicy の基準（人気・説明文の長さ・属性数）を満たすキャラのみ
//  - 非公開作品(is_hidden=true)/欠落作品のキャラは除外（内部リンク無し＝孤立ページの申請を防ぐ）
//  - 重複キャラ(同anilist_id)は正規ページ1件に集約
export const fetchIndexableCharacterIds = async (): Promise<string[]> => {
  const rows: (CanonRow & { anilist_id: number | null })[] = []
  const PAGE = 1000
  let from = 0
  while (true) {
    const { data, error } = await supabase.from('characters').select(CANON_COLS).order('character_id').range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...((data ?? []) as (CanonRow & { anilist_id: number | null })[]))
    if ((data ?? []).length < PAGE) break
    from += PAGE
  }

  const visibleAnimeIds = await fetchVisibleAnimeIdSet()

  // anilist_id ごとにグループ化し、基準を満たす行が1つでもあれば正規ページを採用。
  // anilist_id が無い行は重複判定できないため単独で判定する。
  // 非公開/欠落作品のキャラ行はグループ化前に除外する。
  const ids: string[] = []
  const groups = new Map<number, (CanonRow & { anilist_id: number | null })[]>()
  for (const r of rows) {
    if (r.anime_id == null || !visibleAnimeIds.has(r.anime_id)) continue
    if (r.anilist_id == null) {
      if (isIndexableCharacter(r)) ids.push(r.character_id)
      continue
    }
    const g = groups.get(r.anilist_id)
    if (g) g.push(r)
    else groups.set(r.anilist_id, [r])
  }

  for (const g of groups.values()) {
    if (g.some(isIndexableCharacter)) ids.push(pickCanonical(g))
  }
  return ids
}

export const fetchCharacterTags = async (): Promise<string[]> => {
  const { data, error } = await supabase
    .from('characters').select('tags').not('tags', 'is', null)
  if (error) throw error
  const all = (data ?? []).flatMap((c: { tags: string[] }) => c.tags ?? [])
  return [...new Set(all)].sort()
}

export const fetchCharacters = async (
  page: number = 1,
  perPage: number = 24,
  searchQuery: string = '',
  tagFilter: string = '',
): Promise<{ characters: Character[]; total: number }> => {
  const offset = (page - 1) * perPage

  if (tagFilter) {
    let query = supabase
      .from('characters').select('*', { count: 'exact' }).contains('tags', [tagFilter])
    if (searchQuery) query = query.ilike('name', `%${searchQuery}%`)
    query = query.order('favourites', { ascending: false, nullsFirst: false }).range(offset, offset + perPage - 1)
    const { data, error, count } = await query
    if (error) throw error
    return { characters: (data ?? []) as Character[], total: count ?? 0 }
  }

  const [{ data, error: rpcError }, { count, error: countError }] = await Promise.all([
    supabase.rpc('get_characters_list', {
      p_offset: offset, p_limit: perPage, p_search: searchQuery || null,
    }),
    supabase.from('characters').select('*', { count: 'exact', head: true })
      .ilike('name', searchQuery ? `%${searchQuery}%` : '%'),
  ])

  if (rpcError) throw rpcError
  if (countError) throw countError
  return { characters: (data ?? []) as Character[], total: count ?? 0 }
}
