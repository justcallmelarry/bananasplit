/// <reference path="../pocketbase/pb_data/types.d.ts" />

// PDFs as expense documents (bananasplit#142): invoices, tickets and e-receipts. PocketBase makes
// no thumbnails for them, so the app shows a file tile and never asks for `?thumb=`.

const PDF = 'application/pdf';

migrate(
	(app) => {
		const documents = app.findCollectionByNameOrId('expense_documents');
		const field = documents.fields.getByName('file');
		if (!field.mimeTypes.includes(PDF)) field.mimeTypes = field.mimeTypes.concat([PDF]);
		app.save(documents);
	},
	(app) => {
		const documents = app.findCollectionByNameOrId('expense_documents');
		const field = documents.fields.getByName('file');
		field.mimeTypes = field.mimeTypes.filter((type) => type !== PDF);
		app.save(documents);
	}
);
