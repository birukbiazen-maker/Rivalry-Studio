import type { MetadataRoute } from 'next';

/**
 * Installable web app. iPhone only allows Web Push for apps added to the Home
 * Screen with `display: standalone`, so this is required for push on iOS.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Chewie AI',
    short_name: 'Chewie AI',
    description: 'Football memes, banter and short videos in Amharic and English.',
    start_url: '/home',
    scope: '/',
    display: 'standalone',
    background_color: '#F6F3EC',
    theme_color: '#F6F3EC',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  };
}
