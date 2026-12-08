import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMBEDDING_DIMENSIONS } from '@tabitha/ai'
import { is_scheduler_authorized, run_scheduled_sync } from './scheduled_sync'
import type { ConceptIndex } from './concept_embeddings'
import type { D1Database, VectorizeVector } from '@cloudflare/workers-types'

const GATEWAY_ENV = { CLOUDFLARE_ACCOUNT_ID: 'account', AI_GATEWAY_TOKEN: 'token', GEMINI_PROJECT_ID: 'project', GEMINI_LOCATION: 'global' }

type ConceptRow = { id: string, stem: string, sense: string, part_of_speech: string, level: number, categorization: string, examples: string, curated_examples: string, gloss: string, brief_gloss: string, occurrences: number }
type ComplexTermRow = { id: number, stem: string, sense: string, part_of_speech: string, structure: string, pairing: string, explication: string, ontology_status: string, level: number, notes: string }

const REJOICE_ROW: ConceptRow = {
	id: '1', stem: 'rejoice', sense: 'A', part_of_speech: 'Verb', level: 1, categorization: '', examples: '',
	curated_examples: '', gloss: 'to feel great happiness', brief_gloss: '', occurrences: 0,
}

// A how-to entry for a term the ontology doesn't have yet
const FELLOWSHIP_ROW: ComplexTermRow = {
	id: 1, stem: 'fellowship', sense: '', part_of_speech: 'Noun', structure: 'X has fellowship with Y', pairing: 'friendship',
	explication: 'X and Y spend time together', ontology_status: 'suggested', level: 1, notes: '',
}

/** The database as the sync reads it: the Concepts and Complex_Terms tables, told apart by their SQL. */
function create_fake_db({ concepts, complex_terms }: { concepts: ConceptRow[], complex_terms: ComplexTermRow[] }) {
	function statement(sql: string) {
		return {
			bind: () => statement(sql),
			all: async () => ({ results: sql.includes('FROM Concepts') ? concepts : complex_terms }),
		}
	}

	return {
		prepare: statement,
		withSession() {
			return this
		},
	}
}

function create_fake_index(): ConceptIndex & { vectors: Map<string, VectorizeVector> } {
	const vectors = new Map<string, VectorizeVector>()
	return {
		vectors,
		query: async () => ({ count: 0, matches: [] }),
		upsert: async (new_vectors: VectorizeVector[]) => {
			for (const vector of new_vectors) vectors.set(vector.id, vector)
		},
		getByIds: async (ids: string[]) => ids.flatMap(id => vectors.get(id) ?? []),
		deleteByIds: async (ids: string[]) => {
			for (const id of ids) vectors.delete(id)
		},
	}
}

// The network boundary: the AI Gateway's embedding endpoint
function stub_network({ embedding_status = 200 }: { embedding_status?: number } = {}): void {
	vi.stubGlobal('fetch', async () => {
		if (embedding_status !== 200) return Response.json({ error: { message: 'invalid argument' } }, { status: embedding_status })
		return Response.json({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.1) } })
	})
}

describe('is_scheduler_authorized', () => {
	it('accepts the expected bearer token', () => {
		expect(is_scheduler_authorized({ authorization_header: 'Bearer s3cret', expected_token: 's3cret' })).toBe(true)
	})

	it.each([
		['a wrong token', 'Bearer wrong!'],
		['a token of a different length', 'Bearer s3cret-and-more'],
		['a missing header', null],
		['the token without the Bearer scheme', 's3cret'],
	])('rejects %s', (_, authorization_header) => {
		expect(is_scheduler_authorized({ authorization_header, expected_token: 's3cret' })).toBe(false)
	})

	it.each([
		['unset', undefined],
		['empty', ''],
	])('rejects every request while the expected token is %s', (_, expected_token) => {
		expect(is_scheduler_authorized({ authorization_header: 'Bearer ', expected_token })).toBe(false)
		expect(is_scheduler_authorized({ authorization_header: null, expected_token })).toBe(false)
	})
})

describe('run_scheduled_sync', () => {
	beforeEach(() => {
		vi.spyOn(console, 'info').mockImplementation(() => {})
	})

	afterEach(() => {
		vi.unstubAllGlobals()
	})

	function make_env({ db, index }: { db: ReturnType<typeof create_fake_db>, index: ConceptIndex }) {
		return { ...GATEWAY_ENV, DB_Ontology: db as unknown as D1Database, VECTORIZE_Concepts: index }
	}

	it('embeds the concepts, including a term only a how-to entry knows', async () => {
		stub_network()
		const db = create_fake_db({ concepts: [REJOICE_ROW], complex_terms: [FELLOWSHIP_ROW] })
		const index = create_fake_index()

		const summary = await run_scheduled_sync(make_env({ db, index }))

		expect(summary).toEqual({ embedded: 2, unchanged: 0, failed: 0 })
		expect([...index.vectors.keys()].toSorted()).toEqual(['fellowship--Noun', 'rejoice-A-Verb'])
	})

	it('embeds nothing the second time when no concept text has changed', async () => {
		stub_network()
		const db = create_fake_db({ concepts: [REJOICE_ROW], complex_terms: [FELLOWSHIP_ROW] })
		const index = create_fake_index()
		await run_scheduled_sync(make_env({ db, index }))

		const summary = await run_scheduled_sync(make_env({ db, index }))

		expect(summary).toEqual({ embedded: 0, unchanged: 2, failed: 0 })
	})

	it('logs an error, so Workers Issues alerts, when any concept fails to embed', async () => {
		stub_network({ embedding_status: 400 })
		const error_log = vi.spyOn(console, 'error').mockImplementation(() => {})
		const db = create_fake_db({ concepts: [REJOICE_ROW], complex_terms: [FELLOWSHIP_ROW] })
		const index = create_fake_index()

		const summary = await run_scheduled_sync(make_env({ db, index }))

		expect(summary.failed).toBe(2)
		expect(error_log).toHaveBeenCalledWith(expect.stringContaining('2 failed'))
	})

	it('logs no error when every concept embeds', async () => {
		stub_network()
		const error_log = vi.spyOn(console, 'error').mockImplementation(() => {})

		await run_scheduled_sync(make_env({ db: create_fake_db({ concepts: [REJOICE_ROW], complex_terms: [FELLOWSHIP_ROW] }), index: create_fake_index() }))

		expect(error_log).not.toHaveBeenCalled()
	})
})
