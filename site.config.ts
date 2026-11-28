/**
 * Everything a new site needs to describe itself lives here. Edit this file
 * first when you copy the template.
 *
 * Demo content: "Fieldnote" is a made-up product. Replace the name, domain,
 * description and nav items with the real thing.
 */
export const site = {
  name: 'Jukebox',
  domain: 'https://jukebox.example',
  tagline: 'A planned Katebox rebuild for shared YouTube and SoundCloud queues, with browser playback and server-backed room state.',
  description:
    'A planned Katebox rebuild for shared YouTube and SoundCloud queues, with browser playback and server-backed room state.',
  author: 'Your Name',
  email: 'hello@jukebox.example',
  locale: 'en',

  /**
   * "dark" or "light". Every component reads the tokens in styles/tokens.css,
   * so both themes stay coherent. Pick one per site and keep it.
   */
  theme: 'dark' as 'dark' | 'light',

  nav: [
    { href: '/', label: 'Home' },
    { href: '/guides', label: 'Guides' },
    { href: '/faq', label: 'FAQ' },
    { href: '/about', label: 'About' },
  ],

  footer: {
    product: [
      { href: '/', label: 'Home' },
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
  },
};

export type Site = typeof site;
