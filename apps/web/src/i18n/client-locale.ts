import type { Locale } from './core';

/**
 * The interface language in the browser, for code outside React (the API
 * client translating error messages). API calls only run in the browser, so
 * there is no cross-request sharing to worry about.
 */
let current: Locale = 'en';
export const setClientLocale = (l: Locale) => {
  current = l;
};
export const clientLocale = () => current;
