import { auth } from './auth.svelte.js';
import type { MoneyDisplay, MoneyFormatOptions } from './money.js';

function browserLocale(): string | undefined {
	return typeof navigator === 'undefined' ? undefined : navigator.language;
}

/**
 * The signed-in user's regional format and currency display (bananasplit#63 adds the UI). An
 * empty `format_locale` means "Auto": the browser's full locale, not the UI language.
 */
class FormatPrefs {
	formatLocale = $derived(auth.user?.format_locale || browserLocale());
	display = $derived<MoneyDisplay>(auth.user?.currency_display === 'code' ? 'code' : 'symbol');
	moneyOptions = $derived<MoneyFormatOptions>({
		formatLocale: this.formatLocale,
		display: this.display
	});
}

export const formatPrefs = new FormatPrefs();
