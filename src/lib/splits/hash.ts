/**
 * The tie-break priority of a participant in one expense: FNV-1a over the UTF-16 code units of
 * `seed`, a NUL separator and `key`, then the murmur3 finalizer so keys that differ only in their
 * last character still land far apart. Unsigned 32-bit.
 */
export function tiePriority(seed: string, key: string): number {
	let h = 0x811c9dc5;
	const text = seed + '\u0000' + key;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	h ^= h >>> 16;
	h = Math.imul(h, 0x85ebca6b);
	h ^= h >>> 13;
	h = Math.imul(h, 0xc2b2ae35);
	h ^= h >>> 16;
	return h >>> 0;
}
