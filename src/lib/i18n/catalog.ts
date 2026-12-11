import IntlMessageFormat from 'intl-messageformat';

export type Messages = Record<string, string>;
export type Values = Record<string, unknown>;

/** `{ a: { b: 'x' } }` as `{ 'a.b': 'x' }`: the keys code asks for. */
export function flatten(tree: unknown, prefix = '', into: Messages = {}): Messages {
	if (typeof tree === 'string') {
		into[prefix] = tree;
	} else if (tree && typeof tree === 'object') {
		for (const [key, value] of Object.entries(tree)) {
			flatten(value, prefix ? `${prefix}.${key}` : key, into);
		}
	}
	return into;
}

const formatters = new Map<string, IntlMessageFormat | null>();

function formatter(locale: string, message: string) {
	const id = `${locale}\u0000${message}`;
	let cached = formatters.get(id);
	if (cached === undefined) {
		try {
			cached = new IntlMessageFormat(message, locale);
		} catch {
			cached = null;
		}
		formatters.set(id, cached);
	}
	return cached;
}

/**
 * Renders an ICU message (plural, select, selectordinal, arguments) for `locale`. Null when the
 * message does not parse or lacks a value, so the caller can fall back to another language.
 */
export function render(locale: string, message: string, values?: Values): string | null {
	const compiled = formatter(locale, message);
	if (!compiled) return null;
	try {
		const out = compiled.format(values as Record<string, string | number>);
		return Array.isArray(out) ? out.join('') : String(out);
	} catch {
		return null;
	}
}
