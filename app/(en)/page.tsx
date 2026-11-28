import en from '@/messages/en.json';
import { HomeBody, homeMetadata } from '@/components/pages/home';

export const metadata = homeMetadata('en', en);

export default function Page() {
  return <HomeBody locale="en" t={en} />;
}
