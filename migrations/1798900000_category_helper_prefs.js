/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Two personal switches per group (bananasplit#155): the category suggested from the title and the
// "Frequently used" categories in the picker. Both are on until turned off, and a PocketBase bool
// starts false, so the fields hold the off state. Written through the collection's own rules, like
// `muted`.

migrate(
	(app) => {
		const prefs = app.findCollectionByNameOrId('user_group_prefs');
		prefs.fields.add(new BoolField({ name: 'category_suggestions_off' }));
		prefs.fields.add(new BoolField({ name: 'frequent_categories_off' }));
		app.save(prefs);
	},
	(app) => {
		const prefs = app.findCollectionByNameOrId('user_group_prefs');
		prefs.fields.removeByName('category_suggestions_off');
		prefs.fields.removeByName('frequent_categories_off');
		app.save(prefs);
	}
);
