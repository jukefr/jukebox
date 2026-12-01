import { ImageResponse } from 'next/og';

import { site } from '@/site.config';

export const runtime = 'nodejs';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const palette = {
  paper: '#110c17',
  ink: '#f0ecf7',
  muted: '#aba0be',
  accent: '#c299ff',
  accentInk: '#160e22',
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
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: palette.paper,
          color: palette.ink,
          padding: '64px 72px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ fontSize: 30, fontWeight: 500, letterSpacing: -0.5 }}>{site.name}</div>
        </div>

        <div
          style={{
            display: 'flex',
            fontSize: title.length > 60 ? 58 : 72,
            lineHeight: 1.08,
            letterSpacing: -1.5,
            maxWidth: 980,
            color: palette.ink,
          }}
        >
          {title}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 24, color: palette.muted }}>
          <div style={{ width: 56, height: 3, background: palette.accent }} />
          <div>{new URL(site.domain).host}</div>
        </div>
      </div>
    ),
    size,
  );
}
