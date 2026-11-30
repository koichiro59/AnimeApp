import type { MetadataRoute } from 'next'
import { fetchAllAnimeIds, fetchIndexableCharacterIds } from '@/lib/db'

export const revalidate = 86400

const BASE_URL = 'https://aniref.net'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [animeIds, characterIds] = await Promise.all([
    fetchAllAnimeIds(),
    fetchIndexableCharacterIds(),
  ])

  // 全URLに lastModified を付与。直近でキャラ属性(誕生日/血液型等)を大量補完したため、
  // 再クロールを促すシグナルとして機能する。
  const lastModified = new Date()

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: BASE_URL, lastModified, changeFrequency: 'daily', priority: 1.0 },
    { url: `${BASE_URL}/animes`, lastModified, changeFrequency: 'daily', priority: 0.9 },
    { url: `${BASE_URL}/characters`, lastModified, changeFrequency: 'daily', priority: 0.9 },
  ]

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

  return [...staticRoutes, ...animeRoutes, ...characterRoutes]
}
