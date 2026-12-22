import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/components/ui/toast';
import { QueryProvider } from '@/lib/query';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Rivalry — Your football rivalry. Your creativity. Your entertainment.', template: '%s · Rivalry' },
  description: 'Create AI football memes, banter and short videos in Amharic and English. Battle rival fans, climb the leaderboards, share everywhere.',
  applicationName: 'Rivalry',
  icons: { icon: '/icon.svg', apple: '/icon-192.png' },
};

export const viewport: Viewport = {
  themeColor: '#F6F3EC',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Render every page per request so Next.js can stamp it with the CSP nonce (see src/proxy.ts).
  await connection();
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/Archivo-Variable.ttf" as="font" type="font/ttf" crossOrigin="anonymous" />
      </head>
      <body>
        <QueryProvider>
          <ToastProvider>{children}</ToastProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
