import type { Metadata } from 'next';

import { pageMetadata } from '@/lib/seo';
import { JukeboxRoom } from '@/components/jukebox-room';

type RoomPageProps = {
  params: Promise<{ code: string }>;
};

export async function generateMetadata({ params }: RoomPageProps): Promise<Metadata> {
  const { code } = await params;
  return pageMetadata({
    title: `Room ${code.toUpperCase()} · Jukebox`,
    description: 'A shared YouTube and SoundCloud queue. Add a link and the host keeps it playing.',
    path: `/r/${code.toUpperCase()}`,
    noindex: true,
  });
}

export default async function RoomPage({ params }: RoomPageProps) {
  await params;
  return <JukeboxRoom />;
}
