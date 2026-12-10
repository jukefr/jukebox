import en from '@/messages/en.json';
import { RoomBody, roomMetadata } from '@/components/pages/room';

type RoomPageProps = {
  params: Promise<{ code: string }>;
};

export async function generateMetadata({ params }: RoomPageProps) {
  const { code } = await params;
  return roomMetadata('en', en, code);
}

export default async function RoomPage({ params }: RoomPageProps) {
  const { code } = await params;
  return <RoomBody locale="en" t={en} code={code} />;
}
