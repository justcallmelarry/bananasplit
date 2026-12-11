import { saveLocale } from '../api/account.js';
import { auth } from '../auth.svelte.js';
import { connectivity } from '../connectivity/connectivity.svelte.js';
import { flatten, render, type Messages, type Values } from './catalog.js';
import {
	DEFAULT_LOCALE,
	directionOf,
	isSupportedLocale,
	matchLocale,
	type Direction
} from './locales.js';
import english from './messages/en-US.json';

type Tree = typeof english;
type Paths<T, P extends string = ''> = {
	[K in keyof T & string]: T[K] extends string ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Every key of the English catalogue, so a mistyped key is a type error. */
export type MessageKey = Paths<Tree>;

const STORAGE_KEY = 'bananasplit:locale';

const loaders = import.meta.glob(['./messages/*.json', '!./messages/en-US.json'], {
	import: 'default'
}) as Record<string, () => Promise<unknown>>;

const hasWindow = typeof window !== 'undefined';

type Stored = { code: string; pending: boolean };

function readStored(): Stored | null {
	try {
		const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
		return value && isSupportedLocale(value.code)
			? { code: value.code, pending: value.pending === true }
			: null;
	} catch {
		return null;
	}
}

function writeStored(value: Stored) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
	} catch {
		// private mode or a full disk: the choice then lasts until the page closes
	}
}

/**
 * The interface language (bananasplit#23). The English catalogue is bundled, every other one is
 * loaded when it is first wanted. Reading `version` inside a template or `$derived` makes it
 * follow a language change, so a switch needs no reload.
 */
class I18n {
	locale = $state(DEFAULT_LOCALE);
	dir = $derived<Direction>(directionOf(this.locale));
	/** Bumped when the active catalogue changes. */
	version = $state(0);
	private catalogs = new Map<string, Messages>([[DEFAULT_LOCALE, flatten(english)]]);
	private warned = new Set<string>();

	has(code: string) {
		return this.catalogs.has(code);
	}

	async load(code: string) {
		if (this.catalogs.has(code)) return;
		const load = loaders[`./messages/${code}.json`];
		if (!load) return;
		this.catalogs.set(code, flatten(await load()));
	}

	/** The message for `key` in the active language, else in English; undefined when there is none. */
	lookup(key: string, values?: Values): string | undefined {
		void this.version;
		for (const code of [this.locale, DEFAULT_LOCALE]) {
			const message = this.catalogs.get(code)?.[key];
			if (message === undefined) continue;
			const out = render(code, message, values);
			if (out !== null) return out;
		}
		return undefined;
	}

	/** The message for `key`, or the key itself when no catalogue has it. */
	text(key: string, values?: Values): string {
		const found = this.lookup(key, values);
		if (found !== undefined) return found;
		if (!this.warned.has(key)) {
			this.warned.add(key);
			console.warn(`Missing message: ${key}`);
		}
		return key;
	}

	/** Makes `code` the active language once its catalogue is loaded. */
	async activate(code: string) {
		await this.load(code);
		this.locale = code;
		this.version++;
		if (typeof document !== 'undefined') {
			document.documentElement.lang = code;
			document.documentElement.dir = this.dir;
		}
	}
}

export const i18n = new I18n();

/** The message for `key`; `values` fill its ICU arguments (plural, select, `{name}`). */
export const m = (key: MessageKey, values?: Values) => i18n.text(key, values);

/** Like `m` for a key built at run time, such as a server error code; undefined when it is unknown. */
export const mTry = (key: string, values?: Values) => i18n.lookup(key, values);

/** The language to start in: a change waiting for the account, the account, this device, the browser. */
export function resolveLocale(
	account: string | undefined,
	stored: Stored | null,
	browser: readonly string[] | undefined
): string {
	if (stored?.pending) return stored.code;
	if (account && isSupportedLocale(account)) return account;
	if (stored) return stored.code;
	return matchLocale(browser);
}

/** Loads and applies the starting language. Awaited by the root layout, before anything renders. */
export async function initI18n() {
	if (!hasWindow) return;
	const code = resolveLocale(
		auth.user?.locale,
		readStored(),
		typeof navigator === 'undefined' ? undefined : navigator.languages
	);
	await i18n.activate(code).catch(() => i18n.activate(DEFAULT_LOCALE));
	followAccount();
}

/** Switches the language at once and remembers it; signed in, it also goes to the account. */
export async function setLocale(code: string) {
	if (!isSupportedLocale(code)) return;
	await i18n.activate(code);
	writeStored({ code, pending: auth.user !== null });
	void pushLocale();
}

let pushing = false;

/** Sends a choice that has not reached the account yet, when there is an account and a connection. */
async function pushLocale() {
	const stored = readStored();
	const user = auth.user;
	if (pushing || !stored?.pending || !user || !connectivity.online || auth.needsReauth) return;
	pushing = true;
	try {
		await saveLocale(user.id, stored.code);
		if (readStored()?.code === stored.code) writeStored({ code: stored.code, pending: false });
	} catch {
		// stays pending; the next sign-in or reconnection tries again
	} finally {
		pushing = false;
	}
}

let following = false;

/** Takes the account's language when it changes, and sends a waiting choice when it can. */
function followAccount() {
	if (following) return;
	following = true;
	$effect.root(() => {
		$effect(() => {
			const account = auth.user?.locale;
			void connectivity.online;
			const stored = readStored();
			if (!stored?.pending && account && isSupportedLocale(account) && account !== i18n.locale) {
				void i18n.activate(account).then(() => writeStored({ code: account, pending: false }));
			}
			void pushLocale();
		});
	});
}
