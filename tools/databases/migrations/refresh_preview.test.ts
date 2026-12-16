import { describe, expect, it } from 'bun:test'
import { drop_tables_sql, parse_app, plan_refreshes } from './refresh_preview'

function config_with_previews(preview_names: { bible: string, grammar: string }): string {
	return JSON.stringify({
		d1_databases: [
			{ binding: 'DB_Sources_Bible', database_name: 'Bible_live' },
			{ binding: 'DB_Sources_GrammarIntroduction', database_name: 'Grammar_live' },
		],
		previews: {
			d1_databases: [
				{ binding: 'DB_Sources_Bible', database_name: preview_names.bible },
				{ binding: 'DB_Sources_GrammarIntroduction', database_name: preview_names.grammar },
			],
		},
	})
}

describe('plan_refreshes', () => {
	const bindings = ['DB_Sources_Bible', 'DB_Sources_GrammarIntroduction']

	it("pairs each binding's Previews copy with production's database", () => {
		const config_text = config_with_previews({ bible: 'Bible_preview', grammar: 'Grammar_preview' })

		expect(plan_refreshes({ config_text, bindings })).toEqual([
			{ production_name: 'Bible_live', preview_name: 'Bible_preview' },
			{ production_name: 'Grammar_live', preview_name: 'Grammar_preview' },
		])
	})

	it('refuses the whole refresh when any binding still shares its database with production', () => {
		const config_text = config_with_previews({ bible: 'Bible_preview', grammar: 'Grammar_live' })

		expect(() => plan_refreshes({ config_text, bindings })).toThrow(/both bind "Grammar_live"/)
	})
})

describe('parse_app', () => {
	it('accepts the apps whose Previews have their own copies', () => {
		expect(parse_app('ontology')).toBe('ontology')
		expect(parse_app('sources')).toBe('sources')
	})

	it('rejects anything else, including a missing argument', () => {
		expect(() => parse_app('targets')).toThrow(/ontology or sources/)
		expect(() => parse_app(undefined)).toThrow(/ontology or sources/)
	})
})

describe('drop_tables_sql', () => {
	it('drops every listed table, deferring foreign keys so their order does not matter', () => {
		const sql = drop_tables_sql(['Concepts', 'Changes'])

		expect(sql).toContain('PRAGMA defer_foreign_keys = true;')
		expect(sql).toContain('DROP TABLE IF EXISTS "Concepts";')
		expect(sql).toContain('DROP TABLE IF EXISTS "Changes";')
	})

	it('quotes names so a table name with a quote cannot end the statement early', () => {
		expect(drop_tables_sql(['odd"name'])).toContain('DROP TABLE IF EXISTS "odd""name";')
	})
})
