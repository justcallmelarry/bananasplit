/** The interface languages a user can choose, stored in `users.locale`. The i18n work adds to it. */
export const LANGUAGES = [{ code: 'en', name: 'English' }] as const;

export const DEFAULT_LANGUAGE = 'en';

export const languageName = (code: string) =>
	LANGUAGES.find((language) => language.code === code)?.name ?? code;
