import { saveFormatChoice } from './api/account.js';
import { auth } from './auth.svelte.js';
import { connectivity } from './connectivity/connectivity.svelte.js';
import {
	autoFormatLocale,
	FORMAT_PREFS_KEY,
	parseStoredPrefs,
	reconcile,
	sameChoice,
	type FormatChoice,
	type StoredPrefs
} from './format-prefs.js';
import {
	formatLongDate,
	formatShortDate,
	type DateFormat,
	type DateLong,
	type DateShort
} from './format.js';
import type { MoneyDisplay, MoneyFormatOptions } from './money.js';

const hasWindow = typeof window !== 'undefined';

function load(): StoredPrefs {
	try {
		return parseStoredPrefs(hasWindow ? localStorage.getItem(FORMAT_PREFS_KEY) : null);
	} catch {
		return parseStoredPrefs(null);
	}
}

function save(prefs: StoredPrefs) {
	try {
		localStorage.setItem(FORMAT_PREFS_KEY, JSON.stringify(prefs));
	} catch {
		// private mode or a full disk: the choice then lasts until the page closes
	}
}

/**
 * The regional format and currency display everything reads (bananasplit#63). The choice lives
 * in localStorage, so it works signed out and offline, and follows the account: a change made
 * signed in goes up when the server can be reached, a change made signed out is offered to an
 * account that has no choice of its own, and otherwise the account's values win.
 */
class FormatPrefs {
	private stored = $state<StoredPrefs>(load());
	private pushing = false;

	/** The chosen BCP-47 tag, or `''` for Auto. */
	readonly choice = $derived<FormatChoice>({
		formatLocale: this.stored.formatLocale,
		display: this.stored.display,
		dateShort: this.stored.dateShort,
		dateLong: this.stored.dateLong
	});
	readonly auto = $derived(
		autoFormatLocale(typeof navigator === 'undefined' ? undefined : navigator.languages)
	);
	formatLocale = $derived<string | undefined>(this.stored.formatLocale || this.auto);
	display = $derived<MoneyDisplay>(this.stored.display);
	dateShort = $derived<DateShort>(this.stored.dateShort);
	dateLong = $derived<DateLong>(this.stored.dateLong);
	dateFormat = $derived<DateFormat>({
		formatLocale: this.formatLocale,
		dateShort: this.dateShort,
		dateLong: this.dateLong
	});
	moneyOptions = $derived<MoneyFormatOptions>({
		formatLocale: this.formatLocale,
		display: this.display
	});
	/** A short date as the chosen format writes it (`2026-12-13`). */
	shortDate = (date: Date | string) => formatShortDate(date, this.dateFormat);
	/** A date with the month as a word (`13 Dec 2026`). */
	longDate = (date: Date | string) => formatLongDate(date, this.dateFormat);
	/** A change waiting to reach the account. */
	readonly unsynced = $derived(this.stored.pending !== null && auth.user !== null);

	constructor() {
		if (!hasWindow) return;
		$effect.root(() => {
			$effect(() => {
				const user = auth.user;
				if (!user || auth.needsReauth) return;
				const outcome = reconcile(this.stored, user);
				const changed =
					!sameChoice(outcome.choice, this.choice) ||
					(!outcome.keepPending && this.stored.pending !== null);
				if (changed) {
					this.stored = {
						...outcome.choice,
						pending: outcome.keepPending ? this.stored.pending : null
					};
					save(this.stored);
				}
				if (outcome.push && connectivity.online) void this.push(user.id);
			});
		});
	}

	set(choice: FormatChoice) {
		this.stored = { ...choice, pending: { userId: auth.user?.id ?? null } };
		save(this.stored);
	}

	private async push(userId: string) {
		if (this.pushing) return;
		this.pushing = true;
		const sent = this.choice;
		try {
			await saveFormatChoice(userId, sent);
			const current = this.stored;
			if (sameChoice(this.choice, sent)) {
				this.stored = { ...current, pending: null };
				save(this.stored);
			}
		} catch {
			// stays pending; the next reconnect or sign-in tries again
		} finally {
			this.pushing = false;
		}
	}
}

export const formatPrefs = new FormatPrefs();
