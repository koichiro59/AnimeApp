import type { Metadata } from 'next'
import { fetchAnimes, fetchGenres } from '@/lib/db'
import AnimesClient from './AnimesClient'

export const metadata: Metadata = {
  title: 'アニメ一覧 | アニレフ',
  description: 'キャラクターで選べるアニメ一覧。ジャンルや制作年でフィルタリングして気になるアニメを見つけよう。',
  alternates: { canonical: 'https://aniref.net/animes' },
}

export const revalidate = 3600

export default async function AnimeListPage() {
  // DB取得に失敗(環境変数未設定等)してもビルドを落とさない。クライアント側で再取得される。
  let initialAnimes: Awaited<ReturnType<typeof fetchAnimes>>['animes'] = []
  let initialTotal = 0
  let availableGenres: string[] = []
  try {
    const [animesRes, genres] = await Promise.all([fetchAnimes(1, 20), fetchGenres()])
    initialAnimes = animesRes.animes
    initialTotal = animesRes.total
    availableGenres = genres
  } catch (e) {
    console.error('animes: DB取得に失敗しました', e)
  }

  return (
    <AnimesClient
      initialAnimes={initialAnimes}
      initialTotal={initialTotal}
      availableGenres={availableGenres}
    />
  )
}
