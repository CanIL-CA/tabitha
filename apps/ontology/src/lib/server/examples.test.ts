import { readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { strip_jsonc_comments } from '@tabitha/domain/patterns'
import { SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import type { ConceptExample } from '@tabitha/types'
import { get_examples } from './examples'

// The table comes from Sources' real migration, so a change to it there that breaks this read fails here
const EXHAUSTIVE_EXAMPLES_MIGRATION = new URL('../../../../sources/migrations/sources/0001_add_exhaustive_examples.sql', import.meta.url)

type Example = [stem: string, sense: string, part_of_speech: string, book: number, chapter: number, verse: number, context_json: string]

// D1 is the one true boundary: each text's database stands in as a session over in-memory SQLite
function create_source_db(examples: Partial<Record<SourceText, Example[]>>): (text: SourceText) => D1DatabaseSession {
	const sessions = new Map(SOURCE_TEXTS.map(text => {
		const sqlite = new DatabaseSync(':memory:')
		// The migration also adds a column to Sources and records the new version
		sqlite.exec("CREATE TABLE Sources (id_primary TEXT); CREATE TABLE Version (version TEXT); INSERT INTO Version VALUES ('1.3.0')")
		sqlite.exec(readFileSync(EXHAUSTIVE_EXAMPLES_MIGRATION, 'utf-8'))
		for (const example of examples[text] ?? []) {
			sqlite.prepare('INSERT INTO Exhaustive_Examples VALUES (?, ?, ?, ?, ?, ?, ?)').run(...example)
		}

		const statement = ({ sql, params }: { sql: string, params: SQLInputValue[] }) => ({
			all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
		})
		const session = {
			prepare: (sql: string) => ({ ...statement({ sql, params: [] }), bind: (...params: SQLInputValue[]) => statement({ sql, params }) }),
		} as unknown as D1DatabaseSession
		return [text, session]
	}))

	return text => sessions.get(text)!
}

const LOVE_EXAMPLES = {
	Bible: [
		['love', 'A', 'Verb', 1, 29, 18, '{"Agent":"Jacob"}'],
		['love', 'A', 'Noun', 1, 29, 20, '{}'],
		['love', 'B', 'Verb', 43, 3, 16, '{}'],
	],
	GrammarIntroduction: [['love', 'A', 'Verb', 2, 1, 4, '{}']],
	CommunityDevelopmentTexts: [['love', 'A', 'Verb', 2, 3, 1, '{}']],
} satisfies Record<SourceText, Example[]>

const references = (examples: ConceptExample[]) => examples.map(({ reference }) => reference)

describe('get_examples', () => {
	it("returns a concept's examples from every source text, each named by its text and book", async () => {
		const examples = await get_examples({ source_db: create_source_db(LOVE_EXAMPLES), concept: 'love-A', part_of_speech: 'Verb', source: '' })

		expect(examples).toHaveLength(3)
		expect(references(examples)).toEqual(expect.arrayContaining([
			{ type: 'Bible', id_primary: 'Genesis', id_secondary: 29, id_tertiary: 18 },
			{ type: 'GrammarIntroduction', id_primary: 'Verbs', id_secondary: 1, id_tertiary: 4 },
			{ type: 'CommunityDevelopmentTexts', id_primary: "Kande's Story", id_secondary: 3, id_tertiary: 1 },
		]))
		expect(examples.find(({ reference }) => reference.type === 'Bible')?.context).toEqual({ Agent: 'Jacob' })
	})

	it('reads a concept without a sense as sense A', async () => {
		const examples = await get_examples({ source_db: create_source_db(LOVE_EXAMPLES), concept: 'love', part_of_speech: 'Noun', source: '' })

		expect(references(examples)).toEqual([{ type: 'Bible', id_primary: 'Genesis', id_secondary: 29, id_tertiary: 20 }])
	})

	it('returns only the text that source names, whatever its case', async () => {
		const examples = await get_examples({ source_db: create_source_db(LOVE_EXAMPLES), concept: 'love-A', part_of_speech: 'Verb', source: 'grammarintroduction' })

		expect(references(examples)).toEqual([{ type: 'GrammarIntroduction', id_primary: 'Verbs', id_secondary: 1, id_tertiary: 4 }])
	})

	it("returns nothing for a source that isn't a text", async () => {
		const examples = await get_examples({ source_db: create_source_db(LOVE_EXAMPLES), concept: 'love-A', part_of_speech: 'Verb', source: 'Bib%' })

		expect(examples).toEqual([])
	})

	it("leaves out an example whose book number the text doesn't have", async () => {
		const source_db = create_source_db({ Bible: [['love', 'A', 'Verb', 99, 1, 1, '{}'], ['love', 'A', 'Verb', 66, 1, 1, '{}']] })

		const examples = await get_examples({ source_db, concept: 'love-A', part_of_speech: 'Verb', source: 'Bible' })

		expect(references(examples)).toEqual([{ type: 'Bible', id_primary: 'Revelation', id_secondary: 1, id_tertiary: 1 }])
	})
})

type D1Entry = { binding: string, database_name: string, database_id: string }
type WranglerConfig = { d1_databases: D1Entry[], previews: { d1_databases: D1Entry[] } }

function read_config(app: string): WranglerConfig {
	return JSON.parse(strip_jsonc_comments(readFileSync(new URL(`../../../../${app}/wrangler.jsonc`, import.meta.url), 'utf-8')))
}

const sources_databases = (entries: D1Entry[]) => entries
	.filter(({ binding }) => binding.startsWith('DB_Sources_'))
	.map(({ binding, database_name, database_id }) => ({ binding, database_name, database_id }))
	.sort((a, b) => a.binding.localeCompare(b.binding))

// When Sources is pointed at new databases, the Ontology has to follow, or it reads the old ones' examples
describe("the Ontology's Sources bindings", () => {
	const ontology = read_config('ontology')
	const sources = read_config('sources')

	it('name the databases Sources binds, for every source text', () => {
		expect(sources_databases(ontology.d1_databases)).toEqual(sources_databases(sources.d1_databases))
		expect(sources_databases(ontology.d1_databases).map(({ binding }) => binding).sort()).toEqual(SOURCE_TEXTS.map(text => `DB_Sources_${text}`).sort())
	})

	it('name the Previews copies a Sources Preview binds', () => {
		expect(sources_databases(ontology.previews.d1_databases)).toEqual(sources_databases(sources.previews.d1_databases))
	})
})
