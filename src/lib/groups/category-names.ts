import { mTry } from '../i18n/index.svelte.js';

const slug = (text: string) =>
	text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');

/** A category's name in the user's language; categories the catalogue does not know keep the stored name. */
export function categoryLabel(key: string, stored: string): string {
	const [group, name] = key.split('.');
	return mTry(`Categories.names.${group}.${name}`) ?? stored;
}

/** A category group's name in the user's language, from the stored (English) name. */
export function groupingLabel(stored: string): string {
	return mTry(`Categories.groups.${slug(stored)}`) ?? stored;
}
