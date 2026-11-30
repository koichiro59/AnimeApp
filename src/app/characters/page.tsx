import type { Metadata } from 'next'
import { fetchCharacters, fetchCharacterTags } from '@/lib/db'
import CharactersClient from './CharactersClient'

export const metadata: Metadata = {
  title: 'キャラクター一覧 | アニレフ',
  description: 'アニメキャラクターをタグや名前で検索。髪色・性格・服装など様々な条件でお気に入りのキャラクターを探そう。',
  alternates: { canonical: 'https://aniref.net/characters' },
}

export const revalidate = 3600

export default async function CharacterListPage() {
  // DB取得に失敗(環境変数未設定等)してもビルドを落とさない。クライアント側で再取得される。
  let initialCharacters: Awaited<ReturnType<typeof fetchCharacters>>['characters'] = []
  let initialTotal = 0
  let availableTags: string[] = []
  try {
    const [charRes, tags] = await Promise.all([fetchCharacters(1, 24), fetchCharacterTags()])
    initialCharacters = charRes.characters
    initialTotal = charRes.total
    availableTags = tags
  } catch (e) {
    console.error('characters: DB取得に失敗しました', e)
  }

  return (
    <CharactersClient
      initialCharacters={initialCharacters}
      initialTotal={initialTotal}
      availableTags={availableTags}
    />
  )
}
