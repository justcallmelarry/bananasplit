export const REPOSITORY_URL = 'https://github.com/justcallmelarry/bananasplit';

export const FEATURE_KEYS = [
	'split',
	'settle',
	'offline',
	'currency',
	'recurring',
	'receipt',
	'invite'
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const STEP_KEYS = ['create', 'add', 'settle'] as const;
