import en from '@/messages/en.json';
import { ContactBody, contactMetadata } from '@/components/pages/contact';

export const metadata = contactMetadata('en', en);

export default function Page() {
  return <ContactBody locale="en" t={en} />;
}
