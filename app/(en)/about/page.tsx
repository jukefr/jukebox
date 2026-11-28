import en from '@/messages/en.json';
import { AboutBody, aboutMetadata } from '@/components/pages/about';

export const metadata = aboutMetadata('en', en);

export default function Page() {
  return <AboutBody locale="en" t={en} />;
}
