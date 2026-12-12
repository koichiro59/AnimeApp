import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { fetchAnimeYears, fetchAnimesByYear } from '@/lib/db'

export const dynamicParams = true
export const revalidate = 86400

// 存在する年だけを事前生成パラメータにする。未知の年はISR→該当なしで404。
export async function generateStaticParams() {
  try {
    const years = await fetchAnimeYears()
    return years.map((y) => ({ year: y.year }))
  } catch {
    return []
  }
}

export async function generateMetadata({ params }: { params: Promise<{ year: string }> }): Promise<Metadata> {
  const { year } = await params
  const title = `${year}年のアニメ一覧`
  return {
    title: `${title} | アニレフ`,
    description: `${year}年に放送されたアニメ作品の一覧。各作品の登場キャラクターや声優・プロフィール情報をチェックできます。`,
    alternates: { canonical: `https://aniref.net/animes/year/${year}` },
    openGraph: {
      title: `${title} | アニレフ`,
      description: `${year}年に放送されたアニメ作品の一覧。`,
      url: `https://aniref.net/animes/year/${year}`,
    },
  }
}

export default async function AnimeYearPage({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params
  if (!/^\d{4}$/.test(year)) notFound()

  const animes = await fetchAnimesByYear(year)
  if (animes.length === 0) notFound()

  // 他の年への相互リンク（ハブ同士を繋ぎ、クロール経路を厚くする）
  const years = await fetchAnimeYears().catch(() => [])

  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'ホーム', item: 'https://aniref.net' },
      { '@type': 'ListItem', position: 2, name: 'アニメ作品', item: 'https://aniref.net/animes' },
      { '@type': 'ListItem', position: 3, name: `${year}年`, item: `https://aniref.net/animes/year/${year}` },
    ],
  }

  const collectionLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${year}年のアニメ一覧`,
    url: `https://aniref.net/animes/year/${year}`,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: animes.length,
      itemListElement: animes.map((a, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: a.title,
        url: `https://aniref.net/anime/${a.anime_id}`,
      })),
    },
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionLd) }} />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <nav aria-label="パンくず" className="mb-4">
          <ol className="flex flex-wrap items-center gap-1 text-xs text-gray-400">
            <li><Link href="/" className="hover:text-pink-500">ホーム</Link></li>
            <li aria-hidden>/</li>
            <li><Link href="/animes" className="hover:text-pink-500">アニメ作品</Link></li>
            <li aria-hidden>/</li>
            <li className="text-gray-600">{year}年</li>
          </ol>
        </nav>

        <h1 className="text-xl sm:text-2xl font-bold text-gray-800 mb-1">{year}年のアニメ一覧</h1>
        <p className="text-sm text-gray-400 mb-6">{year}年に放送されたアニメ {animes.length} 作品</p>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {animes.map((anime) => (
            <Link
              key={anime.anime_id}
              href={`/anime/${anime.anime_id}`}
              className="bg-white rounded-2xl overflow-hidden border border-gray-100 hover:border-pink-200 hover:shadow-md transition-all duration-300 group"
            >
              <div className="overflow-hidden">
                {anime.image_url ? (
                  <img
                    src={anime.image_url}
                    alt={anime.title}
                    className="w-full h-44 object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-44 bg-gray-100" />
                )}
              </div>
              <div className="p-3">
                <h2 className="text-sm font-semibold text-gray-800 line-clamp-2">{anime.title}</h2>
                {anime.broadcast_season && (
                  <p className="text-xs text-gray-400 mt-0.5">{anime.broadcast_season}</p>
                )}
              </div>
            </Link>
          ))}
        </div>

        {years.length > 0 && (
          <section className="mt-12 pt-8 border-t border-gray-100">
            <h2 className="text-base font-bold text-gray-700 mb-3">他の年から探す</h2>
            <div className="flex flex-wrap gap-2">
              {years.map((y) => (
                <Link
                  key={y.year}
                  href={`/animes/year/${y.year}`}
                  className={`px-3 py-1.5 text-sm rounded-lg border transition-colors ${
                    y.year === year
                      ? 'bg-pink-50 border-pink-200 text-pink-600 font-medium'
                      : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                  }`}
                >
                  {y.year}年（{y.count}）
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  )
}
