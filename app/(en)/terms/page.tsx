import en from '@/messages/en.json';
import { TermsBody, termsMetadata } from '@/components/pages/terms';

export const metadata = termsMetadata('en', en);

export default function Page() {
  return <TermsBody locale="en" t={en} />;
}
