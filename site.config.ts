/**
 * Everything the site needs to describe itself lives here. Edit this file first
 * when the domain or navigation changes.
 */
export const site = {
  name: 'Jukebox',
  domain: 'https://box.juke.fr',
  tagline: 'A shared YouTube and SoundCloud queue with server-backed rooms and playback in every browser.',
  description:
    'Start a room, share one link, and build a shared YouTube and SoundCloud queue. Every guest plays the same track in their own browser, and rooms survive a restart.',
  author: 'Jukebox',
  email: 'code@juke.fr',
  locale: 'en',

  /**
   * Default stock when neither a saved preference nor `prefers-color-scheme: dark`
   * applies. Every component reads the tokens in styles/tokens.css, so light
   * ("cotton-white") and dark ("midnight-stock") stay coherent.
   */
  theme: 'light' as 'dark' | 'light',

  nav: [
    { href: '/', label: 'Home' },
    { href: '/guides', label: 'Guides' },
    { href: '/stats', label: 'Stats' },
    { href: '/faq', label: 'FAQ' },
    { href: '/about', label: 'About' },
  ],

  footer: {
    product: [
      { href: '/', label: 'Home' },
      { href: '/stats', label: 'Stats' },
      { href: '/guides', label: 'Guides' },
      { href: '/faq', label: 'FAQ' },
      { href: '/styleguide', label: 'Style guide' },
    ],
    legal: [
      { href: '/privacy', label: 'Privacy' },
      { href: '/terms', label: 'Terms' },
      { href: '/contact', label: 'Contact' },
      { href: '/about', label: 'About' },
    ],
  },

  ads: {
    /**
     * Keep this false until AdSense has approved the site. Slots stay out of
     * the layout entirely while it is false, so the page weight is unaffected.
     */
    enabled: false,
    slots: {
      inline: process.env.NEXT_PUBLIC_ADSENSE_SLOT_INLINE ?? '',
      footer: process.env.NEXT_PUBLIC_ADSENSE_SLOT_FOOTER ?? '',
    },
  },

  analytics: {
    /** Umami or Plausible script URL. Empty disables analytics. */
    scriptSrc: '',
    websiteId: '',
  },

  social: {
    github: '',
    kofi: 'https://ko-fi.com/cmoswipe',
  },
};

export type Site = typeof site;
