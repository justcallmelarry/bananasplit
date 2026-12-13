/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Create an expense from a receipt photo (bananasplit#43): the route reads a picture the app
// stored itself, asks a vision model what it says and hands back a draft for the form to fill in.
// Contract: docs/api.md.

const { documentsEnabled } = require(`${__hooks}/lib/documents.js`);
const { getEnv, parseBool } = require(`${__hooks}/lib/env.js`);
const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
const { fieldErrors, jsonBody, requireVerified } = require(`${__hooks}/lib/http.js`);
const { apiKey, chatJson } = require(`${__hooks}/lib/openai.js`);
const { RECEIPT_SCHEMA, base64Encode, receiptPrompt, validateReceipt } = require(
	`${__hooks}/lib/receipt-format.js`
);
const { findOrNull } = require(`${__hooks}/lib/sync.js`);
const { getCurrency } = require(`${__hooks}/lib/validation.js`);

const DEFAULT_MODEL = 'gpt-5-nano';
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const TIMEOUT_SECONDS = 60;

/** The flag, the documents it depends on and a key: without all three the feature does not exist. */
function receiptExtractEnabled() {
	return (
		parseBool(getEnv('ENABLE_RECEIPT_EXTRACT')) && documentsEnabled() && apiKey() !== undefined
	);
}

function imageOf(app, document) {
	const system = app.newFilesystem();
	try {
		const key = `${document.baseFilesPath()}/${document.getString('file')}`;
		const attributes = system.attributes(key);
		if (attributes.size > MAX_IMAGE_BYTES) throw fieldErrors({ documentId: 'tooLarge' });
		const reader = system.getReader(key);
		try {
			return {
				bytes: toBytes(reader, MAX_IMAGE_BYTES),
				type: attributes.contentType || 'image/jpeg'
			};
		} finally {
			reader.close();
		}
	} finally {
		system.close();
	}
}

/** `POST /api/bananasplit/ai/receipt` `{ documentId }`: `{ amount, categoryId, date, title }`. */
function handleReceipt(e, today) {
	requireVerified(e);
	if (!parseBool(getEnv('ENABLE_RECEIPT_EXTRACT')) || !documentsEnabled()) {
		throw new ForbiddenError('Creating an expense from a receipt is turned off.');
	}
	if (apiKey() === undefined) {
		throw new ApiError(503, 'Creating an expense from a receipt is not set up on this server.', {
			receipt: new ValidationError('notConfigured', 'notConfigured')
		});
	}

	const { documentId } = jsonBody(e);
	if (typeof documentId !== 'string' || documentId === '') {
		throw fieldErrors({ documentId: 'required' });
	}
	// Only pictures the app stored itself, in a group the caller can change, and not yet part of an
	// expense: the model is never pointed at anything else, and strangers cannot spend the quota.
	const document = findOrNull(e.app, 'expense_documents', documentId);
	if (!document) throw new NotFoundError('Document not found.');
	const group = writableGroup(e.app, document.getString('group'), e.auth.id);
	if (document.getString('expense') !== '') throw fieldErrors({ documentId: 'attached' });
	// PDFs are documents too (bananasplit#142), but the model is only sent pictures.
	if (/\.pdf$/i.test(document.getString('file'))) throw fieldErrors({ documentId: 'notImage' });

	const categories = e.app.findAllRecords('categories').map((c) => ({
		id: c.id,
		key: c.getString('key'),
		grouping: c.getString('grouping'),
		name: c.getString('name')
	}));
	const image = imageOf(e.app, document);
	const outcome = chatJson({
		model: getEnv('OPENAI_MODEL_RECEIPT_EXTRACT') || DEFAULT_MODEL,
		system: receiptPrompt(categories),
		content: [
			{ type: 'text', text: 'Read this receipt.' },
			{
				type: 'image_url',
				image_url: { url: `data:${image.type};base64,${base64Encode(image.bytes)}` }
			}
		],
		schemaName: 'receipt',
		schema: RECEIPT_SCHEMA,
		timeoutSeconds: TIMEOUT_SECONDS
	});
	if (outcome.failure === 'upstream') {
		throw new ApiError(502, 'The receipt reader is not available. Try again later.', {
			receipt: new ValidationError('unavailable', 'unavailable')
		});
	}

	const receipt = outcome.data
		? validateReceipt(outcome.data, {
				decimalDigits: getCurrency(group.getString('currency_code')).decimal_digits,
				categories,
				today
			})
		: null;
	if (!receipt) {
		throw new ApiError(422, 'Nothing could be read from this receipt.', {
			receipt: new ValidationError('nothingExtracted', 'nothingExtracted')
		});
	}
	return e.json(200, receipt);
}

module.exports = { handleReceipt, receiptExtractEnabled };
