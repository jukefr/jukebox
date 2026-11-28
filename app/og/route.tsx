import { ImageResponse } from 'next/og';

import { site } from '@/site.config';

export const runtime = 'nodejs';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// The same two letters the header mark uses, so a shared card is recognisably
// from the site it links to and not from whatever the template demo was called.
const mark = 'JB';

export function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const title = (searchParams.get('title') ?? site.tagline).slice(0, 110);

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#17181c',
          color: '#ecebe4',
          padding: '64px 72px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            style={{
              width: 44,
              height: 44,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: '#c8f56a',
              color: '#161a0b',
              fontSize: 20,
              fontFamily: 'monospace',
              fontWeight: 700,
              letterSpacing: -1,
              borderRadius: 6,
            }}
          >
            {mark}
          </div>
          <div style={{ fontSize: 26, letterSpacing: -0.5 }}>{site.name}</div>
        </div>

        <div
          style={{
            display: 'flex',
            fontSize: title.length > 60 ? 58 : 72,
            lineHeight: 1.1,
            letterSpacing: -1.5,
            maxWidth: 980,
            color: '#fbfaf4',
          }}
        >
          {title}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 24, color: '#9a9cab' }}>
          <div style={{ width: 56, height: 4, background: '#c8f56a' }} />
          <div>{new URL(site.domain).host}</div>
        </div>
      </div>
    ),
    size,
  );
}
