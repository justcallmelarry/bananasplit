/// <reference path="../pocketbase/pb_data/types.d.ts" />

// The last day a recurring series may make an occurrence on (bananasplit#164), '' for none. The
// recurring job ends the series itself once it has passed.

const DATE_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';

migrate(
	(app) => {
		const series = app.findCollectionByNameOrId('recurring_series');
		series.fields.add(new TextField({ name: 'end_date', pattern: DATE_PATTERN }));
		app.save(series);
	},
	(app) => {
		const series = app.findCollectionByNameOrId('recurring_series');
		series.fields.removeByName('end_date');
		app.save(series);
	}
);
