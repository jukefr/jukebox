export type Guide = {
  slug: string;
  title: string;
  description: string;
  minutes: number;
  date: string;
};

export const guides: Guide[] = [
  {
    slug: 'deploy-to-a-vps',
    title: 'Deploy to a VPS',
    description: 'Caddy for TLS, systemd for the process, and one rsync command per release.',
    minutes: 7,
    date: '2026-11-28',
  },
  {
    slug: 'add-a-page',
    title: 'Add a page',
    description: 'Routes, metadata, navigation and the sitemap, in the order that keeps them in sync.',
    minutes: 5,
    date: '2026-11-28',
  },
  {
    slug: 'turn-on-adsense',
    title: 'Turn on AdSense',
    description: 'What approval needs, where the slots go, and the settings that keep Core Web Vitals green.',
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
