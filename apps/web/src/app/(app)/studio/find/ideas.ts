import { find } from '@/i18n/messages/find';

/** What people look for most. Each is searched for as it is written, in either language. */
export const IDEAS = Object.keys(find.ideas) as (keyof typeof find.ideas)[];
