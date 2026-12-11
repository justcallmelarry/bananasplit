/** Values match the PocketBase select fields and Spliit's Prisma enums. */

export const SPLIT_MODES = ['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT'] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

export const RECURRENCE_RULES = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
export type RecurrenceRule = (typeof RECURRENCE_RULES)[number];

export const ACTIVITY_TYPES = [
	'UPDATE_GROUP',
	'CREATE_EXPENSE',
	'UPDATE_EXPENSE',
	'DELETE_EXPENSE',
	'SCHEDULE_GROUP_DELETION',
	'RESTORE_GROUP',
	'RECURRING_CREATED',
	'RECURRING_OCCURRENCE',
	'RECURRING_UPDATED',
	'RECURRING_PAUSED',
	'RECURRING_RESUMED',
	'RECURRING_ENDED',
	'EXPENSES_BATCH_CREATED',
	'MEMBER_JOINED',
	'MEMBER_LEFT',
	'MEMBER_REMOVED',
	'OWNERSHIP_TRANSFERRED'
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
