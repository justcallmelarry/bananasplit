const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** Largest multiple of 36 below 256: bytes at or above it are redrawn so every character is equally likely. */
const UNBIASED_LIMIT = 252;

/**
 * A new PocketBase record id: 15 characters of `[a-z0-9]`. Minted by the client before saving, so
 * the form preview, the outbox and the server all seed the split engine with the same id.
 */
export function newRecordId(
	random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)
): string {
	let id = '';
	while (id.length < 15) {
		for (const byte of random(new Uint8Array(15))) {
			if (byte < UNBIASED_LIMIT && id.length < 15) id += ALPHABET[byte % ALPHABET.length];
		}
	}
	return id;
}

export const RECORD_ID_PATTERN = /^[a-z0-9]{15}$/;
