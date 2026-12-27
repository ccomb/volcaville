import type { Lang } from './i18n.ts';

/** Three significant figures, powers of ten when the number is too small or too large to read. */
export function figure(value: number, lang: Lang): string {
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB', size = Math.abs(value);
  if (value === 0) return '0';
  if (size >= 1e-3 && size < 1e7) return value.toLocaleString(locale, { maximumSignificantDigits: size >= 1000 ? Math.ceil(Math.log10(size)) : 3 });
  let power = Math.floor(Math.log10(size));
  let lead = Number((value / 10 ** power).toPrecision(3));
  if (Math.abs(lead) >= 10) { lead /= 10; power++; }
  const small = [...String(power)].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)] ?? '⁻').join('');
  return `${lead.toLocaleString(locale)} × 10${small}`;
}

export const percent = (share: number, lang: Lang): string => {
  const digits = Math.abs(share) >= 10 ? 0 : 1;
  const least = 0.1;
  if (share !== 0 && Math.abs(share) < least) return lang === 'fr' ? '< 0,1 %' : '< 0.1%';
  const n = share.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { maximumFractionDigits: digits });
  return lang === 'fr' ? `${n} %` : `${n}%`;
};

/** A text cut at its web addresses. */
export const linked = (text: string): (string | { href: string })[] =>
  text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:)])/).map((part, k) => (k % 2 ? { href: part } : part)).filter((part) => part !== '');

/** "kg CO2-Equivalents" and "kg NMVOC equivalents" as they are usually written. */
export const unitOf = (unit: string): string =>
  unit.replace(/[- ]equivalents?\b/i, ' eq').replace('CO2', 'CO₂').replace('m3', 'm³').replace(/^dimensionless \(pt\)$/, 'pt');
