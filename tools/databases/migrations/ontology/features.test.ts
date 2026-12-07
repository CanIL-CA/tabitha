import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { feature_rows, features_migration_sql, type FeatureRow, type TbtaFeature } from './features'

function tbta_feature({ category = 1, name, values, examples = null }: {
	category?: number
	name: string
	values: string
	examples?: string | null
}): TbtaFeature {
	return { SyntacticCategory: category, OriginalName: name, OriginalValues: values, OriginalExamples: examples }
}

describe('feature_rows', () => {
	test('gives one row per value, with its code and example', () => {
		const tbta_features = [tbta_feature({ name: 'Number', values: 'Singular/S|Plural/P|', examples: 'one book|two books|' })]

		expect(feature_rows({ tbta_features })).toEqual([
			{ category: 'Noun', feature: 'Number', position: 1, code: 'S', value: 'Singular', example: 'one book' },
			{ category: 'Noun', feature: 'Number', position: 1, code: 'P', value: 'Plural', example: 'two books' },
		])
	})

	test("numbers features by their place among their own category's, counting Spare placeholders", () => {
		const tbta_features = [
			tbta_feature({ category: 1, name: 'Number', values: 'Singular/S|' }),
			tbta_feature({ category: 105, name: 'Discourse Genre', values: 'Narrative/N|' }),
			tbta_feature({ category: 1, name: 'Spare 1', values: 'Unspecified/.|' }),
			tbta_feature({ category: 1, name: 'Polarity', values: 'Affirmative/A|' }),
		]

		const positions = feature_rows({ tbta_features }).map(row => [row.category, row.feature, row.position])

		expect(positions).toEqual([
			['Noun', 'Number', 1],
			['Clause', 'Discourse Genre', 1],
			['Noun', 'Spare 1', 2],
			['Noun', 'Polarity', 3],
		])
	})

	test("reads TBTA's Original columns, not a project's working copy", () => {
		const record = {
			...tbta_feature({ name: 'Rhetorical Question', values: 'Not Applicable/N|', examples: 'original example|' }),
			FeatureName: 'Renamed',
			FeatureValues: 'Not Applicable/N|Added by the project/a|',
			FeatureExamples: 'project example|project example|',
		}

		expect(feature_rows({ tbta_features: [record] })).toEqual([
			{ category: 'Noun', feature: 'Rhetorical Question', position: 1, code: 'N', value: 'Not Applicable', example: 'original example' },
		])
	})

	test('gives an empty example to values without one', () => {
		const without_examples = tbta_feature({ name: 'Number', values: 'Singular/S|Plural/P|' })
		const with_fewer_examples = tbta_feature({ name: 'Polarity', values: 'Affirmative/A|Negative/N|', examples: 'yes' })

		const examples = feature_rows({ tbta_features: [without_examples, with_fewer_examples] }).map(row => row.example)

		expect(examples).toEqual(['', '', 'yes', ''])
	})

	test('drops whitespace around the examples', () => {
		const tbta_features = [tbta_feature({ name: 'Number', values: 'Singular/S|Plural/P|', examples: '\t one book|two books \n' })]

		expect(feature_rows({ tbta_features }).map(row => row.example)).toEqual(['one book', 'two books'])
	})

	test('rejects an unknown category', () => {
		expect(() => feature_rows({ tbta_features: [tbta_feature({ category: 9, name: 'Number', values: 'Singular/S|' })] })).toThrow('Unknown SyntacticCategory 9')
	})

	test('rejects a value without a code', () => {
		expect(() => feature_rows({ tbta_features: [tbta_feature({ name: 'Number', values: 'Singular|' })] })).toThrow('Value without a code')
	})
})

describe('features_migration_sql', () => {
	const ADD_FEATURES_MIGRATION = new URL('../../../../apps/ontology/migrations/ontology/0002_add_features.sql', import.meta.url)

	// The Ontology as the migration finds it: Features already filled by 0002, at a version concept approvals have moved on
	function apply_migration({ rows }: {
		rows: FeatureRow[]
	}): Database {
		const db = new Database(':memory:')
		db.run('CREATE TABLE Version (version TEXT); INSERT INTO Version VALUES (NULL)')
		db.run(readFileSync(ADD_FEATURES_MIGRATION, 'utf-8'))
		db.run("UPDATE Version SET version = '4.3.1'")
		db.run(features_migration_sql({ rows, source: "TBTA's test fixture" }))
		return db
	}

	test("replaces every row, in order, and bumps the live version's patch", () => {
		const rows = feature_rows({ tbta_features: [tbta_feature({ name: 'Number', values: 'Singular/S|Plural/P|', examples: 'one book|' })] })

		const db = apply_migration({ rows })

		expect(db.query('SELECT category, feature, position, code, value, example FROM Features ORDER BY rowid').all()).toEqual(rows)
		expect(db.query('SELECT version FROM Version').get()).toEqual({ version: '4.3.2' })
	})

	test('keeps apostrophes in text', () => {
		const rows = feature_rows({ tbta_features: [tbta_feature({ name: 'Rhetorical Question', values: "Expects 'Yes'/Y|", examples: "Matt. 7:22 'Lord, didn't we prophesy?'|" })] })

		const db = apply_migration({ rows })

		expect(db.query('SELECT value, example FROM Features').get()).toEqual({ value: "Expects 'Yes'", example: "Matt. 7:22 'Lord, didn't we prophesy?'" })
	})

	test('rejects two rows for the same code of a feature', () => {
		const rows = feature_rows({ tbta_features: [tbta_feature({ name: 'Number', values: 'Singular/S|Also singular/S|' })] })

		expect(() => apply_migration({ rows })).toThrow('UNIQUE constraint failed')
	})
})
