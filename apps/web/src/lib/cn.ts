import clsx, { type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins classes and resolves Tailwind conflicts so callers can override component defaults. */
export const cn = (...v: ClassValue[]) => twMerge(clsx(v));
