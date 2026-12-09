/// <reference path="../../pocketbase/pb_data/types.d.ts" />

const DEFAULT_CATEGORY_KEY = 'uncategorized.general';

/** Id of the Uncategorized/General category, the fallback for expenses without a category. */
function defaultCategoryId(app) {
	return app.findFirstRecordByData('categories', 'key', DEFAULT_CATEGORY_KEY).id;
}

module.exports = { DEFAULT_CATEGORY_KEY, defaultCategoryId };
