import { pb } from '../pocketbase.js';
import type { FormatChoice } from '../format-prefs.js';

/** Saves the regional format and currency display on the signed-in user's account. */
export const saveFormatChoice = (userId: string, choice: FormatChoice) =>
	pb
		.collection('users')
		.update(
			userId,
			{ format_locale: choice.formatLocale, currency_display: choice.display },
			{ requestKey: null }
		);
