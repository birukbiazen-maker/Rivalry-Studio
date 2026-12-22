import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/components/ui/toast';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { I18nProvider } from '@/i18n/provider';
import { requestLocale } from '@/i18n/server';
import { QueryProvider } from '@/lib/query';
// Amharic interface font (SIL Open Font License), self-hosted from the bundle: Ethiopic glyphs only.
import '@fontsource/abyssinica-sil/ethiopic-400.css';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await requestLocale();
  const t = pick(dict, locale);
  return {
    title: { default: `${t.common.appName} — ${t.common.tagline}`, template: `%s · ${t.common.appName}` },
    description: t.common.metaDescription,
    applicationName: 'Chewie AI',
    icons: { icon: '/icon.svg', apple: '/icon-192.png' },
  };
}

export const viewport: Viewport = {
  themeColor: '#F6F3EC',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Render every page per request so Next.js can stamp it with the CSP nonce (see src/proxy.ts).
  await connection();
  const { locale, chosen } = await requestLocale();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang={locale}>
      <head>
        {/*
          Before any bundle runs: tell Zod not to compile parsers with eval. Our CSP forbids
          eval, and Zod probes for it once, the first time any schema is used (in whichever
          chunk loads first), so a setting made from a module can come too late.
        */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: 'globalThis.__zod_globalConfig=Object.assign(globalThis.__zod_globalConfig||{},{jitless:true})' }} />
        <link rel="preload" href="/fonts/Archivo-Variable.ttf" as="font" type="font/ttf" crossOrigin="anonymous" />
      </head>
      <body>
        <I18nProvider initialLocale={locale} chosen={chosen}>
          <QueryProvider>
            <ToastProvider>{children}</ToastProvider>
          </QueryProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
