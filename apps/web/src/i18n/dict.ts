import type { Dict } from './core';
import { common, lang } from './messages/common';
import { nav, shell } from './messages/shell';
import { auth } from './messages/auth';
import { meta } from './messages/meta';
import { onboarding } from './messages/onboarding';
import { home } from './messages/home';
import { challenge, comments, fixture, post, report } from './messages/cards';

/** Every interface string, English and Amharic side by side. */
export const dict = { common, lang, nav, shell, auth, meta, onboarding, home, post, fixture, challenge, comments, report } as const satisfies Dict;
export type AppMessages = import('./core').Messages<typeof dict>;
