/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Categories a group does not want in its expense form (bananasplit#117). Hiding only affects
// choosing one; expenses keep theirs. Written through PUT .../hidden-categories, so the generic
// API refuses a body with the field.

const GUARD = ' && @request.body.hidden_categories:isset = false';

migrate(
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		const categories = app.findCollectionByNameOrId('categories');
		groups.fields.add(
			new RelationField({
				name: 'hidden_categories',
				collectionId: categories.id,
				maxSelect: 200,
				cascadeDelete: false
			})
		);
		for (const rule of ['createRule', 'updateRule']) {
			if (!groups[rule].includes('hidden_categories')) groups[rule] += GUARD;
		}
		app.save(groups);
	},
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		groups.fields.removeByName('hidden_categories');
		for (const rule of ['createRule', 'updateRule']) {
			if (groups[rule].endsWith(GUARD)) groups[rule] = groups[rule].slice(0, -GUARD.length);
		}
		app.save(groups);
	}
);
