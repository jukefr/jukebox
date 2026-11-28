import en from '@/messages/en.json';
import { FaqBody, faqMetadata } from '@/components/pages/faq';

export const metadata = faqMetadata('en', en);

export default function Page() {
  return <FaqBody locale="en" t={en} />;
}
