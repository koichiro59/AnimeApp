import type { Metadata } from 'next'
import Link from 'next/link'
import { fetchAnimes, fetchGenres, fetchAnimeYears } from '@/lib/db'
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
  let years: Awaited<ReturnType<typeof fetchAnimeYears>> = []
  try {
    const [animesRes, genres, animeYears] = await Promise.all([
      fetchAnimes(1, 20),
      fetchGenres(),
      fetchAnimeYears(),
    ])
    initialAnimes = animesRes.animes
    initialTotal = animesRes.total
    availableGenres = genres
    years = animeYears
  } catch (e) {
    console.error('animes: DB取得に失敗しました', e)
  }

  return (
    <>
      <AnimesClient
        initialAnimes={initialAnimes}
        initialTotal={initialTotal}
        availableGenres={availableGenres}
      />

      {/* サーバー描画のクロール可能な内部リンク。Googlebotが年別ハブ→全アニメ→全キャラへ辿る入口。 */}
      {years.length > 0 && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-12">
          <h2 className="text-base font-bold text-gray-700 mb-3">年代からアニメを探す</h2>
          <div className="flex flex-wrap gap-2">
            {years.map((y) => (
              <Link
                key={y.year}
                href={`/animes/year/${y.year}`}
                className="px-3 py-1.5 text-sm rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 hover:border-pink-200 hover:text-pink-600 transition-colors"
              >
                {y.year}年（{y.count}）
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
