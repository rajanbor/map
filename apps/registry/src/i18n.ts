/**
 * Interface languages. The English text is the key, so templates stay readable and a
 * missing translation shows English. English pages have no prefix; others start with
 * `/<locale>`, so shared caches and search engines keep the languages apart.
 */

import { pl } from "./locales/pl.ts";

export const LOCALES = { en: "English", pl: "Polski" } as const;
export type Locale = keyof typeof LOCALES;

export interface Dictionary {
  readonly text: Readonly<Record<string, string>>;
  /** Forms by CLDR plural category. `#` is the number. */
  readonly plural: Readonly<Record<string, Readonly<Partial<Record<Intl.LDMLPluralRule, string>>>>>;
}

export interface Translate {
  (text: string, values?: Readonly<Record<string, string | number>>): string;
  readonly locale: Locale;
  /** A number with its noun, such as "2 resources". */
  readonly count: (amount: number, noun: "resource" | "star" | "result") => string;
}

const DICTIONARIES: Readonly<Record<Exclude<Locale, "en">, Dictionary>> = { pl };

function create(locale: Locale): Translate {
  const dictionary = locale === "en" ? undefined : DICTIONARIES[locale];
  const rules = new Intl.PluralRules(locale);
  const translate = (text: string, values: Readonly<Record<string, string | number>> = {}) =>
    (dictionary?.text[text] ?? text).replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match));
  const count = (amount: number, noun: string) => {
    const form = rules.select(amount);
    const pattern = dictionary?.plural[noun]?.[form] ?? `# ${noun}${amount === 1 ? "" : "s"}`;
    return pattern.replace("#", String(amount));
  };
  return Object.assign(translate, { locale, count });
}

export const TRANSLATE: Readonly<Record<Locale, Translate>> = { en: create("en"), pl: create("pl") };

export const isLocale = (value: string | undefined): value is Locale => value !== undefined && Object.hasOwn(LOCALES, value);

/** The address of a page in a language. `path` has no prefix. */
export const localPath = (path: string, locale: Locale): string => (locale === "en" ? path : `/${locale}${path === "/" ? "" : path}`);

/** Adds the language to links and forms of a finished page. Text is escaped, so only attributes match. */
export const localizeLinks = (page: string, locale: Locale): string =>
  locale === "en" ? page : page.replace(/ (href|action)="(\/(?!\/|assets\/|auth\/|v1\/|registry\.json)[^"]*)"/g, (_, name: string, path: string) => ` ${name}="${localPath(path, locale)}"`);
