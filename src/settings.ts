import type { Lang } from './i18n.ts';

export interface Settings { lang?: Lang; db?: string; category?: string; quality: 'low' | 'high'; sound: boolean }
const NAME = 'volcaville';

/** Private browsing may refuse storage: the game then forgets, and still runs. */
export function recall<T>(name: string, otherwise: T): T {
  try { return { ...otherwise, ...(JSON.parse(localStorage.getItem(name) ?? '{}') as Partial<T>) }; } catch { return otherwise; }
}
export function keep(name: string, value: unknown): void {
  try { localStorage.setItem(name, JSON.stringify(value)); } catch { /* see above */ }
}
export const settings: Settings = recall<Settings>(NAME, { quality: matchMedia('(pointer: coarse)').matches ? 'low' : 'high', sound: true });
export function set(change: Partial<Settings>): void { Object.assign(settings, change); keep(NAME, settings); }
