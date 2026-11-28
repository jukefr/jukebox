export type Guide = {
  slug: string;
  title: string;
  description: string;
  minutes: number;
  date: string;
};

export const guides: Guide[] = [
  {
    slug: 'start-a-listening-room',
    title: 'Start a listening room',
    description: 'Pick a name, create the room, send the link, and know who controls playback.',
    minutes: 4,
    date: '2026-11-28',
  },
  {
    slug: 'share-a-music-queue',
    title: 'Share a music queue',
    description: 'Add YouTube and SoundCloud links, reorder by drag or keyboard, and use shuffle without losing the order.',
    minutes: 5,
    date: '2026-11-28',
  },
  {
    slug: 'fix-embedded-playback',
    title: 'Fix embedded playback',
    description: 'Why a track stays silent, why a video refuses to embed, and what to try before skipping it.',
    minutes: 6,
    date: '2026-11-28',
  },
];

export function guideBySlug(slug: string) {
  return guides.find((guide) => guide.slug === slug);
}

export function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
