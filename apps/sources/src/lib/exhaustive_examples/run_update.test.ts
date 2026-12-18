import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { D1Database } from '@cloudflare/workers-types'
import { list_primary_ids, type SourceText } from '@tabitha/domain/source'
import { clear_source_feature_map_cache } from '#lib/encoding/features.ts'
import { update_examples } from './run_update'

const RULES_VERSION = 1.0399999618530273
const OLDER_RULES_VERSION = 1.03
const ONTOLOGY_API_HOST = 'https://ontology.tabitha.bible'
const SCHEDULER_TOKEN = 's3cret'

// The table and column come from the real Sources migration, so a mismatch with the SQL under test fails here.
const EXHAUSTIVE_EXAMPLES_MIGRATION = new URL('../../../migrations/sources/0001_add_exhaustive_examples.sql', import.meta.url)

const NOUN_LIST_SLOTS = 35

/** "God rests." A real encoding's shape: a clause holding a noun phrase and a verb phrase, then the noun list. */
const GOD_RESTS = [
	'~\\wd ~\\tg c-IDp00NNNNNNNNNNNVN.............~\\lu {',
	'~\\wd ~\\tg n-SAN.N........~\\lu (~\\wd ~\\tg N-1A1SDAnS3NN........~\\lu God~\\wd ~\\tg ~\\lu )',
	'~\\wd ~\\tg v-S.....~\\lu (~\\wd ~\\tg V-1ArUINAN...........~\\lu rest~\\wd ~\\tg ~\\lu )',
	'~\\wd ~\\tg .-~\\lu .~\\wd ~\\tg ~\\lu }',
	`~|AGod${'|'.repeat(NOUN_LIST_SLOTS - 1)}|`,
].join('')

const GOD_SPEAKS = GOD_RESTS.replace('~\\lu rest', '~\\lu speak')

type Verse = { id_secondary: number, id_tertiary: number, semantic_encoding: string, examples_rules_version: number | null }

// D1 is the one true boundary: this stands in for a database over in-memory SQLite. Like D1, a batch
// runs as one transaction.
function create_d1(sqlite: DatabaseSync): D1Database {
	function statement({ sql, params = [] }: { sql: string, params?: SQLInputValue[] }) {
		return {
			bind: (...bound: SQLInputValue[]) => statement({ sql, params: bound }),
			first: async (column?: string) => {
				const row = sqlite.prepare(sql).get(...params) as Record<string, unknown> | undefined
				return (column && row ? row[column] : row) ?? null
			},
			all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
			run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...params).changes) } }),
			sql,
			params,
		}
	}

	const db = {
		prepare: (sql: string) => statement({ sql }),
		batch: async (statements: { sql: string, params: SQLInputValue[] }[]) => {
			sqlite.exec('BEGIN')
			try {
				const results = statements.map(({ sql, params }) => sqlite.prepare(sql).run(...params))
				sqlite.exec('COMMIT')
				return results
			} catch (error) {
				sqlite.exec('ROLLBACK')
				throw error
			}
		},
		withSession: () => db,
	}
	return db as unknown as D1Database
}

function create_source_text({ text, verses = [] }: { text: SourceText, verses?: Verse[] }) {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec("CREATE TABLE Sources (type TEXT NOT NULL, id_primary TEXT NOT NULL, id_secondary INTEGER NOT NULL, id_tertiary INTEGER NOT NULL, semantic_encoding TEXT NOT NULL) STRICT; CREATE TABLE Version (version TEXT NOT NULL); INSERT INTO Version VALUES ('1.3.0')")
	sqlite.exec(readFileSync(EXHAUSTIVE_EXAMPLES_MIGRATION, 'utf-8'))

	const id_primary = list_primary_ids(text)[0]
	const insert = sqlite.prepare('INSERT INTO Sources VALUES (?, ?, ?, ?, ?, ?)')
	sqlite.exec('BEGIN')
	for (const { id_secondary, id_tertiary, semantic_encoding, examples_rules_version } of verses) {
		insert.run(text, id_primary, id_secondary, id_tertiary, semantic_encoding, examples_rules_version)
	}
	sqlite.exec('COMMIT')

	return {
		db: create_d1(sqlite),
		version: () => (sqlite.prepare('SELECT version FROM Version').get() as { version: string }).version,
		rules_versions: () => (sqlite.prepare('SELECT examples_rules_version FROM Sources ORDER BY id_secondary, id_tertiary').all() as { examples_rules_version: number | null }[])
			.map(({ examples_rules_version }) => examples_rules_version),
		example_stems: ({ id_secondary, id_tertiary }: { id_secondary: number, id_tertiary: number }) => (sqlite.prepare(`
			SELECT concept_stem FROM Exhaustive_Examples WHERE ref_id_secondary = ? AND ref_id_tertiary = ? ORDER BY concept_stem
		`).all(id_secondary, id_tertiary) as { concept_stem: string }[]).map(({ concept_stem }) => concept_stem),
		add_examples: ({ stem, part_of_speech, count }: { stem: string, part_of_speech: string, count: number }) => {
			for (let i = 0; i < count; i++) {
				sqlite.prepare("INSERT INTO Exhaustive_Examples VALUES (?, 'A', ?, 1, 99, ?, '{}')").run(stem, part_of_speech, i + 1)
			}
		},
		/** An encoder's save, as `changes.ts` applies one: the new encoding, and the examples marked out of date. */
		save_edit: ({ id_secondary, id_tertiary, semantic_encoding }: { id_secondary: number, id_tertiary: number, semantic_encoding: string }) => {
			sqlite.prepare('UPDATE Sources SET semantic_encoding = ?, examples_rules_version = NULL WHERE id_secondary = ? AND id_tertiary = ?')
				.run(semantic_encoding, id_secondary, id_tertiary)
		},
	}
}

// Read only by the job: the rules version, the source features and which concepts are complex
function create_ontology() {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec(`
		CREATE TABLE Properties (ComplexConceptInsertionRulesVersion REAL);
		INSERT INTO Properties VALUES (${RULES_VERSION});
		CREATE TABLE Features (category TEXT, feature TEXT, position INTEGER, code TEXT, value TEXT, example TEXT);
		INSERT INTO Features VALUES ('Noun', 'Number', 1, 'S', 'Singular', ''), ('Verb', 'Aspect', 1, 'U', 'Unmarked', '');
		CREATE TABLE Concepts (stem TEXT, sense TEXT, part_of_speech TEXT, level INTEGER);
		INSERT INTO Concepts VALUES ('God', 'A', 'Noun', 1), ('rest', 'A', 'Verb', 1), ('speak', 'A', 'Verb', 1);
	`)
	return create_d1(sqlite)
}

type GeneratorJob = { book: number, chapter: number, verse: number, encoding: string }
type GeneratorAnswer = { text: string } | { error: string, log: string[] }

/**
 * Stands in for the generator Worker behind its binding. By default it answers each verse with its own
 * encoding, which is what generation to the complex concept insertion step gives for a verse whose
 * concepts are all simple.
 */
function create_generator({ rules_version = RULES_VERSION, answer = job => ({ text: job.encoding }), on_call = () => {} }: {
	rules_version?: number
	answer?: (job: GeneratorJob) => GeneratorAnswer
	on_call?: () => void
} = {}) {
	return {
		fetch: async (_url: string, init: { body: string }) => {
			on_call()
			const { jobs } = JSON.parse(init.body) as { jobs: GeneratorJob[] }
			return Response.json({ rules_version, results: jobs.map(answer) })
		},
	}
}

type SentOccurrences = { stem: string, sense: string, part_of_speech: string, occurrences: number }[]

// The network boundary: the Ontology's /scheduled/occurrences, reached through Sources' global fetch
function stub_ontology_endpoint({ status = 200 }: { status?: number } = {}) {
	const sent: { authorization: string | null, occurrences: SentOccurrences }[] = []
	vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>, body: string }) => {
		if (url !== `${ONTOLOGY_API_HOST}/scheduled/occurrences`) return new Response('Not found', { status: 404 })
		sent.push({ authorization: init.headers.authorization, occurrences: (JSON.parse(init.body) as { occurrences: SentOccurrences }).occurrences })
		return status === 200 ? Response.json({ counted_concepts: 1 }) : new Response('Unauthorized', { status })
	})
	return { sent }
}

function create_env({ bible, grammar_introduction, community_development_texts, generator = create_generator() }: {
	bible?: ReturnType<typeof create_source_text>
	grammar_introduction?: ReturnType<typeof create_source_text>
	community_development_texts?: ReturnType<typeof create_source_text>
	generator?: ReturnType<typeof create_generator>
}) {
	return {
		DB_Ontology: create_ontology(),
		GENERATOR: generator,
		DB_Sources_Bible: (bible ?? create_source_text({ text: 'Bible' })).db,
		DB_Sources_GrammarIntroduction: (grammar_introduction ?? create_source_text({ text: 'GrammarIntroduction' })).db,
		DB_Sources_CommunityDevelopmentTexts: (community_development_texts ?? create_source_text({ text: 'CommunityDevelopmentTexts' })).db,
	}
}

function run({ env }: { env: ReturnType<typeof create_env> }) {
	return update_examples({ env, ontology_api_host: ONTOLOGY_API_HOST, scheduler_token: SCHEDULER_TOKEN })
}

const verse = (overrides: Partial<Verse> & Pick<Verse, 'id_tertiary'>): Verse => ({ id_secondary: 1, semantic_encoding: GOD_RESTS, examples_rules_version: null, ...overrides })

beforeEach(() => {
	clear_source_feature_map_cache()
	vi.spyOn(console, 'info').mockImplementation(() => {})
	vi.spyOn(console, 'warn').mockImplementation(() => {})
	vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllGlobals()
})

describe('update_examples', () => {
	it('rebuilds the verses never built or built with older rules, and marks them with the current rules', async () => {
		stub_ontology_endpoint()
		const bible = create_source_text({ text: 'Bible', verses: [
			verse({ id_tertiary: 1 }),
			verse({ id_tertiary: 2, examples_rules_version: OLDER_RULES_VERSION }),
			verse({ id_tertiary: 3, examples_rules_version: RULES_VERSION }),
		] })

		const summary = await run({ env: create_env({ bible }) })

		expect(summary).toMatchObject({ updated_verses: 2, failed_verses: 0 })
		expect(bible.rules_versions()).toEqual([RULES_VERSION, RULES_VERSION, RULES_VERSION])
		expect(bible.example_stems({ id_secondary: 1, id_tertiary: 1 })).toEqual(['God', 'rest'])
		expect(bible.example_stems({ id_secondary: 1, id_tertiary: 2 })).toEqual(['God', 'rest'])
		expect(bible.example_stems({ id_secondary: 1, id_tertiary: 3 })).toEqual([])
	})

	it('leaves a verse edited during the run out of date, so the next run rebuilds it from the new encoding', async () => {
		stub_ontology_endpoint()
		const bible = create_source_text({ text: 'Bible', verses: [verse({ id_tertiary: 1 })] })
		const edit_while_generating = () => bible.save_edit({ id_secondary: 1, id_tertiary: 1, semantic_encoding: GOD_SPEAKS })

		await run({ env: create_env({ bible, generator: create_generator({ on_call: edit_while_generating }) }) })
		expect(bible.rules_versions()).toEqual([null])

		await run({ env: create_env({ bible }) })
		expect(bible.rules_versions()).toEqual([RULES_VERSION])
		expect(bible.example_stems({ id_secondary: 1, id_tertiary: 1 })).toEqual(['God', 'speak'])
	})

	it('records nothing when the generator applies other rules than the Ontology names', async () => {
		stub_ontology_endpoint()
		const bible = create_source_text({ text: 'Bible', verses: [verse({ id_tertiary: 1 })] })

		await expect(run({ env: create_env({ bible, generator: create_generator({ rules_version: OLDER_RULES_VERSION }) }) }))
			.rejects.toThrow('The generator applies complex concept insertion rules 1.03')

		expect(bible.rules_versions()).toEqual([null])
		expect(bible.example_stems({ id_secondary: 1, id_tertiary: 1 })).toEqual([])
		expect(bible.version()).toBe('1.4.0')
	})

	it("builds a verse the generator can't run from its own encoding, marks it current and reports it", async () => {
		stub_ontology_endpoint()
		const bible = create_source_text({ text: 'Bible', verses: [verse({ id_tertiary: 1 }), verse({ id_tertiary: 2 })] })
		const generator = create_generator({ answer: job => job.verse === 1 ? { error: 'The engine produced no text', log: [] } : { text: job.encoding } })

		const summary = await run({ env: create_env({ bible, generator }) })

		expect(summary).toMatchObject({ updated_verses: 2, failed_verses: 1 })
		expect(bible.rules_versions()).toEqual([RULES_VERSION, RULES_VERSION])
		expect(bible.example_stems({ id_secondary: 1, id_tertiary: 1 })).toEqual(['God', 'rest'])
	})

	it('fails the run, recording nothing more, when the generator itself fails', async () => {
		stub_ontology_endpoint()
		const bible = create_source_text({ text: 'Bible', verses: [verse({ id_tertiary: 1 })] })
		const generator = { fetch: async () => new Response('Worker exceeded resource limits', { status: 503, headers: { 'content-type': 'application/json' } }) }

		await expect(run({ env: create_env({ bible, generator }) })).rejects.toThrow('503')

		expect(bible.rules_versions()).toEqual([null])
	})

	it('marks a verse with no encoding without needing the generator', async () => {
		stub_ontology_endpoint()
		const bible = create_source_text({ text: 'Bible', verses: [verse({ id_tertiary: 1, semantic_encoding: '' })] })
		const generator = { fetch: async () => { throw new Error('no generator here') } }

		await run({ env: create_env({ bible, generator }) })

		expect(bible.rules_versions()).toEqual([RULES_VERSION])
	})

	it("raises the patch version of each text whose last out-of-date verse this run rebuilt, and no other text's", async () => {
		stub_ontology_endpoint()
		const bible = create_source_text({ text: 'Bible', verses: [verse({ id_tertiary: 1 })] })
		const grammar_introduction = create_source_text({ text: 'GrammarIntroduction', verses: [verse({ id_tertiary: 1, examples_rules_version: RULES_VERSION })] })

		await run({ env: create_env({ bible, grammar_introduction }) })

		expect(bible.version()).toBe('1.4.1')
		expect(grammar_introduction.version()).toBe('1.4.0')
	})

	it('spreads a large rebuild over several runs, raising the version and recounting only on the last', async () => {
		const { sent } = stub_ontology_endpoint()
		const chapters = Array.from({ length: 751 }, (_, index) => verse({ id_secondary: index + 1, id_tertiary: 1, semantic_encoding: '' }))
		const bible = create_source_text({ text: 'Bible', verses: chapters })
		bible.add_examples({ stem: 'God', part_of_speech: 'Noun', count: 1 })
		const env = create_env({ bible })

		const first = await run({ env })
		expect(first).toEqual({ updated_verses: 750, failed_verses: 0, recalculated_ontology_occurrences: false })
		expect(bible.version()).toBe('1.4.0')
		expect(sent).toEqual([])

		const second = await run({ env })
		expect(second).toEqual({ updated_verses: 1, failed_verses: 0, recalculated_ontology_occurrences: true })
		expect(bible.version()).toBe('1.4.1')
		expect(sent).toHaveLength(1)
	})

	it("sends the Ontology each concept's count across every source text once no verse is out of date", async () => {
		const { sent } = stub_ontology_endpoint()
		const bible = create_source_text({ text: 'Bible', verses: [verse({ id_tertiary: 1 })] })
		bible.add_examples({ stem: 'love', part_of_speech: 'Verb', count: 2 })
		const grammar_introduction = create_source_text({ text: 'GrammarIntroduction' })
		grammar_introduction.add_examples({ stem: 'love', part_of_speech: 'Verb', count: 1 })
		grammar_introduction.add_examples({ stem: 'God', part_of_speech: 'Noun', count: 1 })

		const summary = await run({ env: create_env({ bible, grammar_introduction }) })

		expect(summary.recalculated_ontology_occurrences).toBe(true)
		expect(sent).toEqual([{
			authorization: `Bearer ${SCHEDULER_TOKEN}`,
			occurrences: expect.arrayContaining([
				{ stem: 'love', sense: 'A', part_of_speech: 'Verb', occurrences: 3 },
				{ stem: 'God', sense: 'A', part_of_speech: 'Noun', occurrences: 2 },
				{ stem: 'rest', sense: 'A', part_of_speech: 'Verb', occurrences: 1 },
			]),
		}])
		expect(sent[0].occurrences).toHaveLength(3)
	})

	it('changes nothing when no verse is out of date', async () => {
		const { sent } = stub_ontology_endpoint()
		const bible = create_source_text({ text: 'Bible', verses: [verse({ id_tertiary: 1, examples_rules_version: RULES_VERSION })] })

		const summary = await run({ env: create_env({ bible }) })

		expect(summary).toEqual({ updated_verses: 0, failed_verses: 0, recalculated_ontology_occurrences: false })
		expect(bible.version()).toBe('1.4.0')
		expect(sent).toEqual([])
	})

	it('fails the run when the Ontology refuses the counts', async () => {
		stub_ontology_endpoint({ status: 401 })
		const bible = create_source_text({ text: 'Bible', verses: [verse({ id_tertiary: 1 })] })

		await expect(run({ env: create_env({ bible }) })).rejects.toThrow('The Ontology refused the recalculated occurrences (401)')
	})
})
