import { ImageResponse } from 'next/og';

import { site } from '@/site.config';

export const runtime = 'nodejs';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const palette = {
  paper: '#f1f5f8',
  ink: '#0c0f16',
  muted: '#494d56',
  blue: '#5bcefa',
  pink: '#f5a9b8',
  mix: '#5789b5',
};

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
          flexDirection: 'row',
          background: palette.paper,
          color: palette.ink,
        }}
      >
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '56px 64px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                background: palette.blue,
                color: palette.ink,
                padding: '8px 18px',
                fontSize: 28,
                fontWeight: 900,
                letterSpacing: 1,
                textTransform: 'uppercase',
              }}
            >
              {site.name}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              fontSize: title.length > 60 ? 54 : 68,
              fontWeight: 900,
              lineHeight: 1.04,
              letterSpacing: -1,
              textTransform: 'uppercase',
              maxWidth: 820,
              color: palette.ink,
            }}
          >
            {title}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              fontSize: 24,
              color: palette.muted,
              borderTop: `4px solid ${palette.ink}`,
              paddingTop: 20,
            }}
          >
            <div>{new URL(site.domain).host}</div>
          </div>
        </div>

        <div style={{ width: 220, height: '100%', display: 'flex', flexDirection: 'row' }}>
          <div style={{ width: 100, height: '100%', background: palette.pink }} />
          <div style={{ width: 32, height: '100%', background: palette.mix }} />
          <div style={{ width: 88, height: '100%', background: palette.blue }} />
        </div>
      </div>
    ),
    size,
  );
}
