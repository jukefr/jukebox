import en from '@/messages/en.json';
import { PrivacyBody, privacyMetadata } from '@/components/pages/privacy';

export const metadata = privacyMetadata('en', en);

export default function Page() {
  return <PrivacyBody locale="en" t={en} />;
}
