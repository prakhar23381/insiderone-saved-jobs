// @ts-check
// Messages with {placeholders} and plural forms, plus number formatting by locale.
// Message files live in ./i18n/<locale>.json.

export const LOCALES = ["en", "hi"];

/**
 * @param {Record<string, string | Record<string, string>>} messages
 * @param {string} locale
 */
export function createI18n(messages, locale) {
  const plural = new Intl.PluralRules(locale);
  const money = new Intl.NumberFormat(`${locale}-IN`, { maximumFractionDigits: 0 });
  /**
   * @param {string} key
   * @param {Record<string, string | number>} [vars]  vars.count picks the plural form
   */
  const t = (key, vars = {}) => {
    let msg = messages[key];
    if (msg === undefined) return key; // a missing key shows itself, which is easy to spot
    if (typeof msg === "object") msg = msg[plural.select(Number(vars.count ?? 0))] ?? msg.other ?? key;
    return msg.replace(/\{(\w+)\}/g, (_, name) => {
      const v = vars[name];
      return v === undefined ? `{${name}}` : typeof v === "number" ? money.format(v) : v;
    });
  };
  return {
    locale,
    t,
    /** @param {number | undefined} stipend */
    stipend: (stipend) => (typeof stipend === "number" ? t("job.stipend", { amount: stipend }) : t("job.noStipend")),
  };
}

/** @typedef {ReturnType<typeof createI18n>} I18n */

/** Pick a supported locale from what the browser prefers. @param {readonly string[]} preferred */
export function pickLocale(preferred) {
  for (const p of preferred) {
    const base = p.toLowerCase().split("-")[0];
    if (LOCALES.includes(base)) return base;
  }
  return "en";
}
