import { ar } from './ar';
import { es } from './es';
import { fr } from './fr';
import { om } from './om';

/** The languages whose words live in a file of their own; English and Amharic are where the lists are. */
export const TONGUES = { om, ar, fr, es };
export type { Tongue } from './tongue';
