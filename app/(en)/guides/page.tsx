import en from '@/messages/en.json';
import { GuidesBody, guidesMetadata } from '@/components/pages/guides';

export const metadata = guidesMetadata('en', en);

export default function Page() {
  return <GuidesBody locale="en" t={en} />;
}
