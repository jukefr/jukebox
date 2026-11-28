import { NotFoundBody } from '@/components/pages/not-found';

export const metadata = {
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return <NotFoundBody />;
}
