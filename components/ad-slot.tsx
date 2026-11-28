import { site } from '@/site.config';

type SlotKey = keyof typeof site.ads.slots;

/**
 * Server component. Renders nothing at all unless ads are enabled in
 * site.config.ts, a client id is set in the environment, and the slot has an
 * id. That keeps the layout free of empty space during AdSense review.
 */
export function AdSlot({ slot }: { slot: SlotKey }) {
  const client = process.env.NEXT_PUBLIC_ADSENSE_CLIENT;
  const slotId = site.ads.slots[slot];

  if (!site.ads.enabled || !client || !slotId) return null;

  return (
    <aside className="ad-slot" aria-label="Advertisement">
      <span className="ad-slot__label">Advertisement</span>
      <ins
        className="adsbygoogle"
        style={{ display: 'block' }}
        data-ad-client={client}
        data-ad-slot={slotId}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </aside>
  );
}
