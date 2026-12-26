import type { Dict } from './core';
import { common, lang, languages } from './messages/common';
import { nav, shell } from './messages/shell';
import { auth } from './messages/auth';
import { meta } from './messages/meta';
import { onboarding } from './messages/onboarding';
import { home } from './messages/home';
import { challenge, comments, fixture, post, report } from './messages/cards';
import { inbox } from './messages/inbox';
import { emailChange, myVoice, push, settings } from './messages/settings';
import { myFan } from './messages/fan';
import { friendFan } from './messages/friend';
import { guest } from './messages/guest';
import { banter } from './messages/banter';
import { telegram } from './messages/telegram';
import { predictions } from './messages/predictions';
import { shootout } from './messages/shootout';
import { copilot } from './messages/copilot';
import { mashup } from './messages/mashup';
import { dashboard, posting } from './messages/posting';
import { scriptRating } from './messages/script-rating';
import { billing } from './messages/billing';
import { meme, renderPage, studio, videoEditor, videoNew } from './messages/studio';
import { landing, legal } from './messages/landing';
import { battle, battles, brand, communities, createBattle, creations, explore, clubs, community, errorPage, postPage, profile, publish } from './messages/misc';

/** Every interface string, English and Amharic side by side. */
export const dict = { common, languages, guest, banter, telegram, predictions, shootout, mashup, copilot, posting, dashboard, scriptRating, lang, nav, shell, auth, meta, onboarding, home, post, fixture, challenge, comments, report, inbox, settings, emailChange, myVoice, myFan, friendFan, push, billing, errorPage, clubs, brand, community, publish, postPage, profile, battles, battle, createBattle, communities, explore, creations, studio, meme, videoNew, videoEditor, renderPage, landing, legal } as const satisfies Dict;
export type AppMessages = import('./core').Messages<typeof dict>;
