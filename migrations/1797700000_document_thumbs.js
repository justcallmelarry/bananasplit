/// <reference path="../pocketbase/pb_data/types.d.ts" />

// A larger thumbnail for the document grid (bananasplit#80): 100x100 is soft at 80 CSS pixels on
// a high-density screen. The old size stays declared, so nothing that asks for it breaks.

const SIZE = '256x256';

migrate(
	(app) => {
		const documents = app.findCollectionByNameOrId('expense_documents');
		const field = documents.fields.getByName('file');
		if (!field.thumbs.includes(SIZE)) field.thumbs = field.thumbs.concat([SIZE]);
		app.save(documents);
	},
	(app) => {
		const documents = app.findCollectionByNameOrId('expense_documents');
		const field = documents.fields.getByName('file');
		field.thumbs = field.thumbs.filter((size) => size !== SIZE);
		app.save(documents);
	}
);
