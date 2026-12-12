/**
 * Puts text on the clipboard. `navigator.clipboard` only exists on secure origins, and a
 * self-hosted instance is often opened over plain http on the local network, so fall back to
 * selecting a hidden field and copying from it.
 */
export async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return copyFromField(text);
	}
}

function copyFromField(text: string): boolean {
	if (typeof document === 'undefined') return false;
	const field = document.createElement('textarea');
	field.value = text;
	field.setAttribute('readonly', '');
	field.setAttribute('aria-hidden', 'true');
	field.style.position = 'fixed';
	field.style.insetBlockStart = '0';
	field.style.opacity = '0';
	const previous = document.activeElement;
	document.body.append(field);
	try {
		field.select();
		return document.execCommand('copy');
	} catch {
		return false;
	} finally {
		field.remove();
		if (previous && previous instanceof HTMLElement) previous.focus();
	}
}
