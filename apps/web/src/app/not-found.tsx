import { PitchArt } from '@/components/illustrations';
import { Logo } from '@/components/brand';
import { ButtonLink } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-5">
      <div className="max-w-md text-center">
        <Logo className="justify-center" />
        <PitchArt className="mx-auto mt-8 w-56" />
        <h1 className="display mt-6 text-[52px] text-ink">Offside.</h1>
        <p className="mt-2 text-[15px] text-ink-3">That page doesn’t exist — or it was flagged by the linesman. Let’s get you back in play.</p>
        <div className="mt-6 flex justify-center gap-2">
          <ButtonLink href="/home">Go to your feed</ButtonLink>
          <ButtonLink href="/" variant="secondary">
            Home page
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
