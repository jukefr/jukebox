import type { MetadataRoute } from 'next';

import { site } from '@/site.config';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        // Rooms live at /r/CODE and /<locale>/r/CODE. They are noindex anyway;
        // this keeps a crawler from following an invite it finds somewhere.
        disallow: ['/styleguide', '/r/', '/*/r/'],
      },
    ],
    sitemap: new URL('/sitemap.xml', site.domain).toString(),
    host: site.domain,
  };
}
