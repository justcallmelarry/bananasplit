/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Sync protocol (bananasplit#55): tombstones for the change feed, and the hashes the expense
// routes use to recognise a replayed write. Tombstones are server-only: the feed route reads them.

migrate(
	(app) => {
		app.save(
			new Collection({
				type: 'base',
				name: 'tombstones',
				listRule: null,
				viewRule: null,
				createRule: null,
				updateRule: null,
				deleteRule: null,
				fields: [
					// `expenses`, `participants`, `recurring_series`, or `members` (a user who left or
					// was removed: `record_id` is the user id). Plain ids, since the rows are gone.
					{ type: 'text', name: 'collection', required: true, max: 32 },
					{ type: 'text', name: 'record_id', required: true, max: 15 },
					{ type: 'text', name: 'group', max: 15 },
					{ type: 'date', name: 'deleted_at', required: true },
					{ type: 'number', name: 'rev', onlyInt: true, min: 0 },
					{ type: 'text', name: 'external_source', max: 64 },
					{ type: 'text', name: 'external_id', max: 128 }
				],
				indexes: [
					'CREATE INDEX `idx_tombstones_group_deleted_at` ON `tombstones` (`group`, `deleted_at`)',
					'CREATE INDEX `idx_tombstones_collection_record` ON `tombstones` (`collection`, `record_id`)',
					'CREATE INDEX `idx_tombstones_deleted_at` ON `tombstones` (`deleted_at`)'
				]
			})
		);

		const expenses = app.findCollectionByNameOrId('expenses');
		expenses.fields.add(new TextField({ name: 'create_hash', max: 64, hidden: true }));
		expenses.fields.add(new TextField({ name: 'write_hash', max: 64, hidden: true }));
		app.save(expenses);
	},
	(app) => {
		const expenses = app.findCollectionByNameOrId('expenses');
		expenses.fields.removeByName('create_hash');
		expenses.fields.removeByName('write_hash');
		app.save(expenses);
		app.delete(app.findCollectionByNameOrId('tombstones'));
	}
);
