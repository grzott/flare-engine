import { Signal } from '@flare-engine/events';
import { formatMessage } from './format.js';
import { resolveLocale } from './resolve.js';
import type { LocaleCode, MessageValues, StringTable } from './types.js';

export interface LocalizationManagerOptions {
  tables: Record<LocaleCode, StringTable>;
  initialLocale: LocaleCode;
  fallbackLocale: LocaleCode;
}

/** The table installed for `locale`. A code that is only a key of `Object.prototype` has none. */
function ownTable(
  tables: Record<LocaleCode, StringTable>,
  locale: LocaleCode,
): StringTable | undefined {
  return Object.hasOwn(tables, locale) ? tables[locale] : undefined;
}

/** The message `table` holds for `key` as its own entry. */
function ownMessage(table: StringTable | undefined, key: string): string | undefined {
  return table !== undefined && Object.hasOwn(table, key) ? (table[key] ?? undefined) : undefined;
}

/**
 * Owns the active locale + string tables. `t(key, values?)` renders a message
 * using the active locale, falling back to the fallback locale, then the raw
 * key. A message taken from the fallback table is pluralised with the fallback
 * locale's rules, since its text is in that language. `onChange` fires whenever
 * the active locale is swapped. `setTable` replaces a locale's table in place —
 * enables hot-reload in dev.
 */
export class LocalizationManager {
  private _tables: Record<LocaleCode, StringTable>;
  private _locale: LocaleCode;
  private readonly _fallback: LocaleCode;
  readonly onChange: Signal<string> = new Signal<LocaleCode>();

  constructor(options: LocalizationManagerOptions) {
    this._tables = { ...options.tables };
    this._fallback = options.fallbackLocale;
    this._locale = options.initialLocale;
  }

  get locale(): LocaleCode {
    return this._locale;
  }

  get fallback(): LocaleCode {
    return this._fallback;
  }

  availableLocales(): LocaleCode[] {
    return Object.keys(this._tables);
  }

  setLocale(locale: LocaleCode): void {
    if (this._locale === locale) return;
    this._locale = locale;
    this.onChange.emit(locale);
  }

  /** Pick the best-matching locale from the given requests and make it active. */
  negotiateLocale(requested: readonly LocaleCode[]): LocaleCode {
    const chosen = resolveLocale(requested, this.availableLocales(), this._fallback);
    this.setLocale(chosen);
    return chosen;
  }

  /** Replace (or install) a locale's table. Emits `onChange` if it targets the active locale. */
  setTable(locale: LocaleCode, table: StringTable): void {
    // Defined, not assigned: assigning the key `__proto__` would swap the map's prototype.
    Object.defineProperty(this._tables, locale, {
      value: table,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    if (locale === this._locale) this.onChange.emit(locale);
  }

  has(key: string): boolean {
    const active = ownTable(this._tables, this._locale);
    const fallback = ownTable(this._tables, this._fallback);
    return (
      (active !== undefined && Object.hasOwn(active, key)) ||
      (fallback !== undefined && Object.hasOwn(fallback, key))
    );
  }

  t(key: string, values?: MessageValues): string {
    const message = ownMessage(ownTable(this._tables, this._locale), key);
    if (message !== undefined) return formatMessage(message, values, this._locale);
    const fallbackMessage = ownMessage(ownTable(this._tables, this._fallback), key);
    if (fallbackMessage !== undefined)
      return formatMessage(fallbackMessage, values, this._fallback);
    return formatMessage(key, values, this._locale);
  }
}
