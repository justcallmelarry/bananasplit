export type Segment = { text: string; href?: string };

const CANDIDATE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
const TRAILING = /[.,;:!?'"]$/;
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

function count(text: string, char: string) {
	return text.split(char).length - 1;
}

/** Drops sentence punctuation and unbalanced closing brackets that were not part of the address. */
function trim(candidate: string): string {
	let end = candidate;
	for (;;) {
		const last = end.at(-1) ?? '';
		if (TRAILING.test(last)) end = end.slice(0, -1);
		else if (last in PAIRS && count(end, last) > count(end, PAIRS[last])) end = end.slice(0, -1);
		else return end;
	}
}

function hrefOf(shown: string): string | null {
	const candidate = /^www\./i.test(shown) ? `https://${shown}` : shown;
	try {
		const url = new URL(candidate);
		const web = url.protocol === 'http:' || url.protocol === 'https:';
		return web && url.hostname.includes('.') ? url.href : null;
	} catch {
		return null;
	}
}

/**
 * Splits text into plain parts and web links. Only `http(s)://` and `www.` addresses become
 * links, and each is parsed with `URL` and kept only when it is http or https, so `javascript:`
 * and `data:` text can never turn into a link. The parts are rendered as text, never as HTML.
 */
export function linkify(text: string): Segment[] {
	const segments: Segment[] = [];
	let from = 0;
	const push = (value: string, href?: string) => {
		if (value) segments.push(href ? { text: value, href } : { text: value });
	};
	for (const match of text.matchAll(CANDIDATE)) {
		const shown = trim(match[0]);
		const href = hrefOf(shown);
		if (!href) continue;
		push(text.slice(from, match.index));
		push(shown, href);
		from = match.index + shown.length;
	}
	push(text.slice(from));
	return segments;
}
