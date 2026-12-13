/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Web push (bananasplit#116): one row per browser a user turned notifications on in, written only
// by the routes in hooks/push.pb.js, plus `muted` on the per-group preferences.

migrate(
	(app) => {
		app.save(
			new Collection({
				type: 'base',
				name: 'push_subscriptions',
				listRule: null,
				viewRule: null,
				createRule: null,
				updateRule: null,
				deleteRule: null,
				fields: [
					{
						type: 'relation',
						name: 'user',
						required: true,
						collectionId: '_pb_users_auth_',
						cascadeDelete: true,
						maxSelect: 1
					},
					{ type: 'text', name: 'endpoint', required: true, max: 2048 },
					{ type: 'text', name: 'p256dh', required: true, max: 200 },
					{ type: 'text', name: 'auth', required: true, max: 100 },
					{ type: 'text', name: 'label', max: 200 },
					{ type: 'autodate', name: 'created', onCreate: true, onUpdate: false },
					{ type: 'autodate', name: 'updated', onCreate: true, onUpdate: true }
				],
				indexes: [
					'CREATE UNIQUE INDEX `idx_push_subscriptions_endpoint` ON `push_subscriptions` (`endpoint`)',
					'CREATE INDEX `idx_push_subscriptions_user` ON `push_subscriptions` (`user`)'
				]
			})
		);

		const prefs = app.findCollectionByNameOrId('user_group_prefs');
		prefs.fields.add(new BoolField({ name: 'muted' }));
		app.save(prefs);
	},
	(app) => {
		app.delete(app.findCollectionByNameOrId('push_subscriptions'));
		const prefs = app.findCollectionByNameOrId('user_group_prefs');
		prefs.fields.removeByName('muted');
		app.save(prefs);
	}
);
