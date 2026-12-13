import type { MetadataRoute } from 'next'
import { fetchAllAnimeIds, fetchIndexableCharacterIds, fetchAnimeYears } from '@/lib/db'

export const revalidate = 86400

const BASE_URL = 'https://aniref.net'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // 全URLに lastModified を付与。直近でキャラ属性(誕生日/血液型等)を大量補完したため、
  // 再クロールを促すシグナルとして機能する。
  const lastModified = new Date()

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: BASE_URL, lastModified, changeFrequency: 'daily', priority: 1.0 },
    { url: `${BASE_URL}/animes`, lastModified, changeFrequency: 'daily', priority: 0.9 },
    { url: `${BASE_URL}/characters`, lastModified, changeFrequency: 'daily', priority: 0.9 },
  ]

  // DB取得に失敗(環境変数未設定等)してもビルドを落とさず、最低限のサイトマップを返す
  let animeIds: string[] = []
  let characterIds: string[] = []
  let years: Awaited<ReturnType<typeof fetchAnimeYears>> = []
  try {
    ;[animeIds, characterIds, years] = await Promise.all([
      fetchAllAnimeIds(),
      fetchIndexableCharacterIds(),
      fetchAnimeYears(),
    ])
  } catch (e) {
    console.error('sitemap: DB取得に失敗したため静的ルートのみ返します', e)
    return staticRoutes
  }

  // 年別ハブ（クロール経路の中核。全アニメ→全キャラへの入口）
  const yearRoutes: MetadataRoute.Sitemap = years.map((y) => ({
    url: `${BASE_URL}/animes/year/${y.year}`,
    lastModified,
    changeFrequency: 'weekly',
    priority: 0.8,
  }))

  const animeRoutes: MetadataRoute.Sitemap = animeIds.map((id) => ({
    url: `${BASE_URL}/anime/${id}`,
    lastModified,
    changeFrequency: 'weekly',
    priority: 0.7,
  }))

  const characterRoutes: MetadataRoute.Sitemap = characterIds.map((id) => ({
    url: `${BASE_URL}/character/${id}`,
    lastModified,
    changeFrequency: 'weekly',
    priority: 0.6,
  }))

  return [...staticRoutes, ...yearRoutes, ...animeRoutes, ...characterRoutes]
}
