/**
 * 検索エンジンに公開(index)するキャラページの基準。
 * noindex・サイトマップ・canonical・scripts/graph が全てここを参照する。基準の変更はこのファイルだけで行う。
 */
export const INDEX_MIN_FAVOURITES = 100
export const INDEX_MIN_DESCRIPTION_LENGTH = 100
export const INDEX_MIN_ATTRIBUTES = 2

/**
 * お気に入り数(AniList=海外中心)では拾えない日本での人気キャラを手動で公開対象に加える character_id。
 * お気に入り数の基準だけを免除する。説明文・属性の品質基準は免除しない。
 */
export const INDEX_ALLOWLIST: ReadonlySet<string> = new Set<string>([])

export type IndexPolicyInput = {
  character_id: string
  favourites: number | null
  description: string | null
  voice_actor: string | null
  age: number | null
  height: number | null
  birthday: string | null
  tags: string[] | null
}

const countAttributes = (c: IndexPolicyInput): number =>
  [!!c.voice_actor, !!c.birthday, c.age != null, c.height != null, (c.tags?.length ?? 0) > 0].filter(Boolean).length

export const isIndexableCharacter = (c: IndexPolicyInput): boolean =>
  ((c.favourites ?? 0) >= INDEX_MIN_FAVOURITES || INDEX_ALLOWLIST.has(c.character_id)) &&
  (c.description?.trim().length ?? 0) >= INDEX_MIN_DESCRIPTION_LENGTH &&
  countAttributes(c) >= INDEX_MIN_ATTRIBUTES
