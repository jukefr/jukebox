import en from '@/messages/en.json';
import { StatsBody, statsMetadata } from '@/components/pages/stats';

export const dynamic = 'force-dynamic';

export const metadata = statsMetadata('en', en);

export default async function Page() {
  return <StatsBody locale="en" t={en} />;
}
