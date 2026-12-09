/// <reference path="../pocketbase/pb_data/types.d.ts" />

const VERIFIED = '@request.auth.verified = true';
const GROUP_MEMBER = `${VERIFIED} && group.members.id ?= @request.auth.id`;
const EXPENSE_GROUP_MEMBER = `${VERIFIED} && expense.group.members.id ?= @request.auth.id`;

const MAX_AMOUNT = 10_000_000_00;
const DATE_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';
const SPLIT_MODES = ['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT'];
const RECURRENCE_RULES = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const ACTIVITY_TYPES = [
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
	'EXPENSES_BATCH_CREATED'
];
const USERS = '_pb_users_auth_';

function timestamps() {
	return [
		{ type: 'autodate', name: 'created', onCreate: true, onUpdate: false },
		{ type: 'autodate', name: 'updated', onCreate: true, onUpdate: true }
	];
}

// Expenses, paid-for rows, series and activities are written by server routes only.
function readOnly(rule) {
	return { listRule: rule, viewRule: rule, createRule: null, updateRule: null, deleteRule: null };
}

migrate(
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		const participants = app.findCollectionByNameOrId('participants');
		const categories = app.findCollectionByNameOrId('categories');

		const series = new Collection({
			type: 'base',
			name: 'recurring_series',
			...readOnly(GROUP_MEMBER),
			fields: [
				{
					type: 'relation',
					name: 'group',
					required: true,
					collectionId: groups.id,
					cascadeDelete: true,
					maxSelect: 1
				},
				{
					type: 'select',
					name: 'rule',
					required: true,
					values: RECURRENCE_RULES.slice(1),
					maxSelect: 1
				},
				{ type: 'number', name: 'anchor_day', onlyInt: true, min: 1, max: 31 },
				{ type: 'text', name: 'next_date', pattern: DATE_PATTERN },
				{
					type: 'select',
					name: 'status',
					required: true,
					values: ['active', 'paused', 'ended'],
					maxSelect: 1
				},
				{ type: 'number', name: 'occurrences', onlyInt: true, min: 0 },
				{ type: 'relation', name: 'created_by', collectionId: USERS, maxSelect: 1 },
				{ type: 'text', name: 'ended_at', pattern: DATE_PATTERN },
				{ type: 'number', name: 'rev', onlyInt: true, min: 0 },
				...timestamps()
			],
			indexes: [
				'CREATE INDEX `idx_recurring_series_group_status` ON `recurring_series` (`group`, `status`)',
				'CREATE INDEX `idx_recurring_series_status_next` ON `recurring_series` (`status`, `next_date`)'
			]
		});
		app.save(series);

		const expenses = new Collection({
			type: 'base',
			name: 'expenses',
			...readOnly(GROUP_MEMBER),
			fields: [
				{
					type: 'relation',
					name: 'group',
					required: true,
					collectionId: groups.id,
					cascadeDelete: true,
					maxSelect: 1
				},
				{ type: 'text', name: 'expense_date', required: true, pattern: DATE_PATTERN },
				{ type: 'text', name: 'title', required: true, min: 2, max: 200 },
				{ type: 'relation', name: 'category', collectionId: categories.id, maxSelect: 1 },
				{
					type: 'number',
					name: 'amount',
					required: true,
					onlyInt: true,
					min: -MAX_AMOUNT,
					max: MAX_AMOUNT
				},
				{
					type: 'number',
					name: 'original_amount',
					onlyInt: true,
					min: -MAX_AMOUNT,
					max: MAX_AMOUNT
				},
				{ type: 'text', name: 'original_currency', pattern: '^[A-Z]{3}$' },
				{ type: 'number', name: 'conversion_rate', min: 0 },
				{
					type: 'relation',
					name: 'paid_by',
					required: true,
					collectionId: participants.id,
					cascadeDelete: true,
					maxSelect: 1
				},
				{ type: 'bool', name: 'is_reimbursement' },
				{ type: 'select', name: 'split_mode', required: true, values: SPLIT_MODES, maxSelect: 1 },
				{ type: 'text', name: 'notes', max: 5000 },
				{
					type: 'select',
					name: 'recurrence_rule',
					required: true,
					values: RECURRENCE_RULES,
					maxSelect: 1
				},
				{ type: 'relation', name: 'series', collectionId: series.id, maxSelect: 1 },
				{ type: 'relation', name: 'created_by', collectionId: USERS, maxSelect: 1 },
				{ type: 'number', name: 'rev', onlyInt: true, min: 0 },
				{ type: 'text', name: 'external_source', max: 64 },
				{ type: 'text', name: 'external_id', max: 128 },
				...timestamps()
			],
			indexes: [
				'CREATE INDEX `idx_expenses_group_date` ON `expenses` (`group`, `expense_date`)',
				'CREATE INDEX `idx_expenses_group_created` ON `expenses` (`group`, `created`)',
				'CREATE INDEX `idx_expenses_group_updated` ON `expenses` (`group`, `updated`)',
				'CREATE INDEX `idx_expenses_series` ON `expenses` (`series`)',
				"CREATE UNIQUE INDEX `idx_expenses_external` ON `expenses` (`group`, `external_source`, `external_id`) WHERE `external_id` != ''"
			]
		});
		app.save(expenses);

		series.fields.add(
			new RelationField({ name: 'last_expense', collectionId: expenses.id, maxSelect: 1 })
		);
		app.save(series);

		app.save(
			new Collection({
				type: 'base',
				name: 'expense_paid_for',
				...readOnly(EXPENSE_GROUP_MEMBER),
				fields: [
					{
						type: 'relation',
						name: 'expense',
						required: true,
						collectionId: expenses.id,
						cascadeDelete: true,
						maxSelect: 1
					},
					{
						type: 'relation',
						name: 'participant',
						required: true,
						collectionId: participants.id,
						cascadeDelete: true,
						maxSelect: 1
					},
					{ type: 'number', name: 'shares', required: true, onlyInt: true, min: 1 },
					// The owed amount computed by the split engine at write time; balances sum these.
					{ type: 'number', name: 'amount', onlyInt: true, min: -MAX_AMOUNT, max: MAX_AMOUNT }
				],
				indexes: [
					'CREATE UNIQUE INDEX `idx_expense_paid_for_expense_participant` ON `expense_paid_for` (`expense`, `participant`)',
					'CREATE INDEX `idx_expense_paid_for_participant` ON `expense_paid_for` (`participant`)'
				]
			})
		);

		app.save(
			new Collection({
				type: 'base',
				name: 'expense_documents',
				listRule: GROUP_MEMBER,
				viewRule: GROUP_MEMBER,
				// Uploaded before the expense exists; the expense routes attach them.
				createRule: `${GROUP_MEMBER} && @request.body.expense:isset = false`,
				updateRule: null,
				deleteRule: `${GROUP_MEMBER} && expense = ''`,
				fields: [
					{
						type: 'relation',
						name: 'group',
						required: true,
						collectionId: groups.id,
						cascadeDelete: true,
						maxSelect: 1
					},
					{
						type: 'relation',
						name: 'expense',
						collectionId: expenses.id,
						cascadeDelete: true,
						maxSelect: 1
					},
					{
						type: 'file',
						name: 'file',
						required: true,
						maxSelect: 1,
						maxSize: 10 * 1024 * 1024,
						mimeTypes: [
							'image/jpeg',
							'image/png',
							'image/webp',
							'image/gif',
							'image/heic',
							'image/heif'
						],
						thumbs: ['100x100'],
						protected: true
					},
					{ type: 'number', name: 'width', onlyInt: true, min: 1 },
					{ type: 'number', name: 'height', onlyInt: true, min: 1 },
					...timestamps()
				],
				indexes: ['CREATE INDEX `idx_expense_documents_expense` ON `expense_documents` (`expense`)']
			})
		);

		app.save(
			new Collection({
				type: 'base',
				name: 'activities',
				...readOnly(GROUP_MEMBER),
				fields: [
					{
						type: 'relation',
						name: 'group',
						required: true,
						collectionId: groups.id,
						cascadeDelete: true,
						maxSelect: 1
					},
					{ type: 'relation', name: 'user', collectionId: USERS, maxSelect: 1 },
					{ type: 'autodate', name: 'time', onCreate: true, onUpdate: false },
					{
						type: 'select',
						name: 'activity_type',
						required: true,
						values: ACTIVITY_TYPES,
						maxSelect: 1
					},
					{ type: 'relation', name: 'participant', collectionId: participants.id, maxSelect: 1 },
					// Plain ids, not relations: the activity outlives a deleted expense or series.
					{ type: 'text', name: 'expense', max: 15 },
					{ type: 'text', name: 'series', max: 15 },
					{ type: 'text', name: 'data', max: 10000 }
				],
				indexes: ['CREATE INDEX `idx_activities_group_time` ON `activities` (`group`, `time`)']
			})
		);

		const OWN_PREFS = `${VERIFIED} && user = @request.auth.id && group.members.id ?= @request.auth.id`;
		app.save(
			new Collection({
				type: 'base',
				name: 'user_group_prefs',
				listRule: OWN_PREFS,
				viewRule: OWN_PREFS,
				createRule: `${VERIFIED} && @request.body.user = @request.auth.id && group.members.id ?= @request.auth.id`,
				updateRule: `${OWN_PREFS} && @request.body.user:isset = false && @request.body.group:isset = false`,
				deleteRule: OWN_PREFS,
				fields: [
					{
						type: 'relation',
						name: 'user',
						required: true,
						collectionId: USERS,
						cascadeDelete: true,
						maxSelect: 1
					},
					{
						type: 'relation',
						name: 'group',
						required: true,
						collectionId: groups.id,
						cascadeDelete: true,
						maxSelect: 1
					},
					{ type: 'bool', name: 'favorite' },
					{ type: 'json', name: 'default_splitting', maxSize: 20000 },
					...timestamps()
				],
				indexes: [
					'CREATE UNIQUE INDEX `idx_user_group_prefs_user_group` ON `user_group_prefs` (`user`, `group`)'
				]
			})
		);
	},
	(app) => {
		for (const name of [
			'user_group_prefs',
			'activities',
			'expense_documents',
			'expense_paid_for'
		]) {
			app.delete(app.findCollectionByNameOrId(name));
		}
		const series = app.findCollectionByNameOrId('recurring_series');
		series.fields.removeByName('last_expense');
		app.save(series);
		app.delete(app.findCollectionByNameOrId('expenses'));
		app.delete(app.findCollectionByNameOrId('recurring_series'));
	}
);
