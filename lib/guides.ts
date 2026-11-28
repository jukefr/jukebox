/**
 * The guide registry. Titles, descriptions and prose live in `messages/`, so
 * they travel with a locale. This file only holds the facts every locale
 * shares: the slug in the URL, the read time and the publication date.
 */
export type Guide = {
  slug: string;
  minutes: number;
  date: string;
};

export const guides: Guide[] = [
  { slug: 'start-a-listening-room', minutes: 4, date: '2026-11-28' },
  { slug: 'share-a-music-queue', minutes: 5, date: '2026-11-28' },
  { slug: 'fix-embedded-playback', minutes: 6, date: '2026-11-28' },
];

export function guideBySlug(slug: string) {
  return guides.find((guide) => guide.slug === slug);
}
