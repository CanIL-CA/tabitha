import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { get_source_features, load_source_feature_map } from './features'

// The Ontology's migrations own the Features table (docs/decisions/0029-feature-definitions-in-the-ontology.md),
// so this builds it from the real migration file. A migration that renames or drops a column Sources
// reads fails here, before it reaches a deploy.
const FEATURES_MIGRATION = new URL('../../../../ontology/migrations/ontology/0002_add_features.sql', import.meta.url)

// D1 is the one true boundary: this stands in for a session over an in-memory SQLite database.
function ontology_db(): D1DatabaseSession {
	const sqlite = new DatabaseSync(':memory:')
	// The migration also records the Ontology's new version
	sqlite.exec("CREATE TABLE Version (version TEXT); INSERT INTO Version VALUES ('4.0.2')")
	sqlite.exec(readFileSync(FEATURES_MIGRATION, 'utf-8'))
	return {
		prepare: (sql: string) => ({ all: async () => ({ results: sqlite.prepare(sql).all() }) }),
	} as unknown as D1DatabaseSession
}

describe("Sources reading the Ontology migration's Features", () => {
	it('returns every definition with the columns Sources uses', async () => {
		const features = await get_source_features(ontology_db())

		expect(features).toHaveLength(875)
		expect(features[0]).toEqual({ category: 'Noun', feature: 'Number', position: 1, code: 'S', value: 'Singular', example: '' })
	})

	it("lists a feature's values in TBTA's order, so the first is its default", async () => {
		const feature_map = await load_source_feature_map(ontology_db())

		const number = feature_map.get('Noun')?.find(feature => feature.name === 'Number')
		expect(number?.values.map(value => value.code).slice(0, 2)).toEqual(['S', 'D'])
	})
})
