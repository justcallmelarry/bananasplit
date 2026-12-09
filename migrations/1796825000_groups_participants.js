/// <reference path="../pocketbase/pb_data/types.d.ts" />

const VERIFIED = '@request.auth.verified = true';
const GROUP_MEMBER = `${VERIFIED} && members.id ?= @request.auth.id`;
const PARENT_GROUP_MEMBER = `${VERIFIED} && group.members.id ?= @request.auth.id`;

// Owners may edit the group's own fields through the generic API. Membership, ownership, the
// invite key, deletion scheduling and the sync revision only change through custom routes.
const GROUP_UPDATE = [
	`${VERIFIED} && owner = @request.auth.id`,
	...['members', 'owner', 'invite_key', 'delete_at', 'rev'].map(
		(field) => `@request.body.${field}:isset = false`
	)
].join(' && ');

// A client-created group starts with exactly its creator as owner and only member. Groups with
// guest participants are created atomically by the create-group route (bananasplit#18).
const GROUP_CREATE = [
	VERIFIED,
	'@request.body.owner = @request.auth.id',
	'@request.body.members:length = 1',
	'@request.body.members:each = @request.auth.id',
	'@request.body.invite_key:isset = false',
	'@request.body.delete_at:isset = false',
	'@request.body.rev:isset = false'
].join(' && ');

migrate(
	(app) => {
		const groups = new Collection({
			type: 'base',
			name: 'groups',
			listRule: GROUP_MEMBER,
			viewRule: GROUP_MEMBER,
			createRule: GROUP_CREATE,
			updateRule: GROUP_UPDATE,
			deleteRule: null,
			fields: [
				{ type: 'text', name: 'name', required: true, min: 2, max: 50 },
				{ type: 'text', name: 'information', max: 10000 },
				// Defaults to "$" in hooks/groups.pb.js.
				{ type: 'text', name: 'currency', required: true, min: 1, max: 5 },
				{ type: 'text', name: 'currency_code', pattern: '^[A-Z]{3}$' },
				{
					type: 'relation',
					name: 'owner',
					required: true,
					collectionId: '_pb_users_auth_',
					maxSelect: 1
				},
				{
					type: 'relation',
					name: 'members',
					required: true,
					collectionId: '_pb_users_auth_',
					maxSelect: 999
				},
				{
					type: 'text',
					name: 'invite_key',
					required: true,
					min: 32,
					max: 32,
					pattern: '^[a-z0-9]+$',
					autogeneratePattern: '[a-z0-9]{32}'
				},
				{ type: 'date', name: 'delete_at' },
				{ type: 'number', name: 'rev', onlyInt: true, min: 0 },
				{ type: 'autodate', name: 'created', onCreate: true, onUpdate: false },
				{ type: 'autodate', name: 'updated', onCreate: true, onUpdate: true }
			],
			indexes: [
				'CREATE INDEX `idx_groups_owner` ON `groups` (`owner`)',
				'CREATE UNIQUE INDEX `idx_groups_invite_key` ON `groups` (`invite_key`)',
				'CREATE INDEX `idx_groups_delete_at` ON `groups` (`delete_at`)'
			]
		});
		app.save(groups);

		const participants = new Collection({
			type: 'base',
			name: 'participants',
			listRule: PARENT_GROUP_MEMBER,
			viewRule: PARENT_GROUP_MEMBER,
			// Participants change through custom routes (create group, join, group settings), which
			// keep names unique, claim guests and write activity entries.
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{
					type: 'relation',
					name: 'group',
					required: true,
					collectionId: groups.id,
					cascadeDelete: true,
					maxSelect: 1
				},
				{ type: 'text', name: 'name', required: true, min: 2, max: 50 },
				{ type: 'relation', name: 'user', collectionId: '_pb_users_auth_', maxSelect: 1 },
				{ type: 'number', name: 'rev', onlyInt: true, min: 0 },
				{ type: 'autodate', name: 'created', onCreate: true, onUpdate: false },
				{ type: 'autodate', name: 'updated', onCreate: true, onUpdate: true }
			],
			indexes: [
				'CREATE INDEX `idx_participants_group` ON `participants` (`group`)',
				"CREATE UNIQUE INDEX `idx_participants_group_user` ON `participants` (`group`, `user`) WHERE `user` != ''",
				'CREATE UNIQUE INDEX `idx_participants_group_name` ON `participants` (`group`, `name` COLLATE NOCASE)'
			]
		});
		app.save(participants);
	},
	(app) => {
		app.delete(app.findCollectionByNameOrId('participants'));
		app.delete(app.findCollectionByNameOrId('groups'));
	}
);
