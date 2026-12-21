import type { ReactNode } from 'react';
import { Logo, LogoMark } from '@/components/brand';
import { MemePreview } from '@/components/meme-preview';
import { DEFAULT_MEME_SPEC } from '@rivalry/shared';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(480px,0.9fr)]">
      <aside className="relative hidden overflow-hidden bg-pitch p-10 text-chalk lg:flex lg:flex-col">
        <div className="pitch-lines absolute inset-0" aria-hidden />
        <div className="relative">
          <Logo inverse />
        </div>
        <div className="relative my-auto">
          <div className="mx-auto w-[min(420px,80%)] -rotate-3 rounded-[28px] bg-ink p-3 shadow-[var(--shadow-pop)]">
            <MemePreview
              className="aspect-square overflow-hidden rounded-[20px]"
              spec={{ ...DEFAULT_MEME_SPEC, template: 'split_derby', topText: 'Rivals in August', bottomText: '"This is our year"', primaryColor: '#F2B705', secondaryColor: '#6B3E26', homeLabel: 'SGE', awayLabel: 'BUN' }}
            />
          </div>
          <blockquote className="mx-auto mt-10 max-w-md text-center">
            <p className="display text-[40px] leading-[0.95]">Every match is a new meme.</p>
            <p className="am mt-3 text-[17px] text-chalk/80">እያንዳንዱ ጨዋታ አዲስ ቀልድ ነው።</p>
          </blockquote>
        </div>
        <p className="relative text-[12px] text-chalk/60">Independent fan platform. Not affiliated with any league or club.</p>
      </aside>
      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden">
          <Logo />
        </div>
        <div className="mx-auto my-auto w-full max-w-[420px] py-10">{children}</div>
        <div className="flex items-center justify-center gap-2 text-[12px] text-ink-4">
          <LogoMark size={16} /> Heat, not hate.
        </div>
      </main>
    </div>
  );
}
