/// <reference path="../pocketbase/pb_data/types.d.ts" />

migrate(
	(app) => {
		const categories = new Collection({
			type: 'base',
			name: 'categories',
			listRule: "@request.auth.id != ''",
			viewRule: "@request.auth.id != ''",
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{
					type: 'text',
					name: 'key',
					required: true,
					max: 100,
					pattern: '^[a-z0-9-]+\\.[a-z0-9-]+$'
				},
				{ type: 'text', name: 'grouping', required: true, max: 50 },
				{ type: 'text', name: 'name', required: true, max: 50 },
				{ type: 'number', name: 'sort_order', onlyInt: true, min: 0 },
				// Spliit's Category.id, for importing Spliit exports.
				{ type: 'number', name: 'spliit_id', onlyInt: true, min: 0 }
			],
			indexes: [
				'CREATE UNIQUE INDEX `idx_categories_key` ON `categories` (`key`)',
				'CREATE INDEX `idx_categories_sort_order` ON `categories` (`sort_order`)'
			]
		});
		app.save(categories);
	},
	(app) => {
		app.delete(app.findCollectionByNameOrId('categories'));
	}
);
