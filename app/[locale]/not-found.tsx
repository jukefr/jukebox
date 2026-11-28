import { NotFoundBody } from '@/components/pages/not-found';

export const metadata = {
  robots: { index: false, follow: true },
};

/**
 * The copy comes from the shell's context: this file gets no params, so the
 * layout is the only place that knows which locale failed to resolve.
 */
export default function NotFound() {
  return <NotFoundBody />;
}
