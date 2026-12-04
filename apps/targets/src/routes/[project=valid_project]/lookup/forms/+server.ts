import { cached_json, is_json_object, read_json_body, type BodyProblem } from '@tabitha/api-client'
import { normalize_wildcards } from '@tabitha/domain/patterns'
import { decode_lexicon_features, load_lexical_feature_map, type LexicalFeatureMap } from '#lib/server/features.js'
import type { RequestHandler } from './$types'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import type { TargetFormResult } from '@tabitha/types'
import type { DbRowLexicon } from '#lib/types.js'

// D1 rejects a statement with more than 100 bound parameters, and each batch query also binds the project.
const MAX_WORDS_PER_QUERY = 99
const MAX_WORDS_PER_BATCH = 1000

// D1 rejects a LIKE pattern over 50 bytes, so only a wildcard search uses LIKE. An exact word, however
// long, matches with `=` and instr(), which are case-insensitive here to agree with LIKE.
const WORD_MATCHERS = {
	wildcard: {
		stem_condition: 'stem LIKE ?',
		forms_condition: 'forms LIKE ?',
		forms_value: (word: string) => `%|${word}|%`,
	},
	exact: {
		stem_condition: 'stem = ? COLLATE NOCASE',
		forms_condition: 'instr(lower(forms), ?) > 0',
		forms_value: (word: string) => `|${word.toLowerCase()}|`,
	},
}

export async function GET({ locals: { db }, params: { project }, url: { searchParams } }: Parameters<RequestHandler>[0]) {
	const word = normalize_wildcards(searchParams.get('word') ?? '')
	const { stem_condition, forms_condition, forms_value } = WORD_MATCHERS[word.includes('%') ? 'wildcard' : 'exact']

	const stem_sql = `
		SELECT *
		FROM Lexicon
		WHERE project = ?
			AND ${stem_condition}
	`
	const forms_sql = `
		SELECT *
		FROM Lexicon
		WHERE project = ?
			AND ${forms_condition}
	`

	const [{ results: stem_matches }, { results: forms_matches }, form_name_by_position, lexical_feature_map] = await Promise.all([
		db.prepare(stem_sql).bind(project, word).all<DbRowLexicon>(),
		db.prepare(forms_sql).bind(project, forms_value(word)).all<DbRowLexicon>(),
		get_form_name_by_position({ db, project }),
		load_lexical_feature_map({ db, project }),
	])

	const forms = to_form_results({ word, stem_matches: stem_matches ?? [], forms_matches: forms_matches ?? [], form_name_by_position, lexical_feature_map })

	return cached_json({ data: forms })
}

/**
 * Looks up many words in one request, so a long passage doesn't cost one request per word.
 * Words match exactly (case-insensitive); unlike GET, `*` and `%` are not wildcards here.
 * Responds with each requested word mapped to its forms.
 */
export async function POST({ locals: { db }, params: { project }, request }: Parameters<RequestHandler>[0]) {
	const words = await read_json_body({ request, parse: parse_words })

	const unique_words: string[] = [...new Set(words.map(word => word.toLowerCase()))]
	const word_chunks = chunk({ items: unique_words, size: MAX_WORDS_PER_QUERY })

	const [stem_rows, forms_rows, form_name_by_position, lexical_feature_map] = await Promise.all([
		Promise.all(word_chunks.map(chunk_words => select_by_stems({ db, project, words: chunk_words }))),
		Promise.all(word_chunks.map(chunk_words => select_by_forms({ db, project, words: chunk_words }))),
		get_form_name_by_position({ db, project }),
		load_lexical_feature_map({ db, project }),
	]).catch(cause => {
		console.error('Batch forms lookup failed', { project, word_count: unique_words.length, words: unique_words })
		throw cause
	})
	const stem_candidates = stem_rows.flat()
	const forms_candidates = forms_rows.flat()

	const forms_by_word: Record<string, TargetFormResult[]> = Object.fromEntries(words.map(word => {
		const lowercase_word = word.toLowerCase()
		const stem_matches = stem_candidates.filter(row => row.stem.toLowerCase() === lowercase_word)
		const forms_matches = forms_candidates.filter(row => row.forms.toLowerCase().includes(`|${lowercase_word}|`))

		return [word, to_form_results({ word, stem_matches, forms_matches, form_name_by_position, lexical_feature_map })]
	}))

	return Response.json(forms_by_word)
}

function parse_words(body: unknown): string[] | BodyProblem {
	const words = is_json_object(body) ? body.words : undefined
	if (!Array.isArray(words) || !words.every(word => typeof word === 'string')) return { problem: '"words" must be an array of strings' }
	if (words.length > MAX_WORDS_PER_BATCH) return { problem: `"words" can hold at most ${MAX_WORDS_PER_BATCH} words` }

	return words
}

async function select_by_stems({ db, project, words }: { db: D1DatabaseSession, project: string, words: string[] }): Promise<DbRowLexicon[]> {
	const placeholders = words.map(() => '?').join(', ')
	// `stem COLLATE NOCASE` matches the (project, stem NOCASE) index; `lower(stem)` would read every stem in the project
	const sql = `
		SELECT *
		FROM Lexicon
		WHERE project = ?
			AND stem COLLATE NOCASE IN (${placeholders})
	`
	const { results } = await db.prepare(sql).bind(project, ...words).all<DbRowLexicon>()
	return results ?? []
}

async function select_by_forms({ db, project, words }: { db: D1DatabaseSession, project: string, words: string[] }): Promise<DbRowLexicon[]> {
	const { forms_condition, forms_value } = WORD_MATCHERS.exact
	const forms_filters = words.map(() => forms_condition).join(' OR ')
	const sql = `
		SELECT *
		FROM Lexicon
		WHERE project = ?
			AND (${forms_filters})
	`
	const { results } = await db.prepare(sql).bind(project, ...words.map(forms_value)).all<DbRowLexicon>()
	return results ?? []
}

async function get_form_name_by_position({ db, project }: { db: D1DatabaseSession, project: string }): Promise<Map<string, string>> {
	const form_names_sql = `
		SELECT part_of_speech, position, name
		FROM Form_Names
		WHERE project = ?
	`
	const { results } = await db.prepare(form_names_sql).bind(project).all<DbRowFormName>()

	return new Map((results ?? []).map(({ part_of_speech, position, name }) => [form_name_key({ part_of_speech, position }), name]))
}

function to_form_results({ word, stem_matches, forms_matches, form_name_by_position, lexical_feature_map }: {
	word: string
	stem_matches: DbRowLexicon[]
	forms_matches: DbRowLexicon[]
	form_name_by_position: Map<string, string>
	lexical_feature_map: LexicalFeatureMap
}): TargetFormResult[] {
	const forms: TargetFormResult[] = []

	for (const lexicon_row of stem_matches) {
		const { id, stem: base_stem, part_of_speech, constituents } = lexicon_row
		const stem = derive_stem({ base_stem, constituents })
		const features = decode_features_if_any({ lexicon_row, lexical_feature_map })

		forms.push({ id, stem, part_of_speech, form: 'Stem', ...features })
	}

	for (const lexicon_row of forms_matches) {
		const { id, stem: base_stem, part_of_speech, constituents, forms: encoded_forms } = lexicon_row
		const stem = derive_stem({ base_stem, constituents })
		const features = decode_features_if_any({ lexicon_row, lexical_feature_map })

		const matched_indices = trim_pipes(encoded_forms)
			.split('|')
			.map((form, i) => is_match(form) ? i : -1)
			.filter(i => i > -1)

		for (const i of matched_indices) {
			const position = i + 1
			const name = form_name_by_position.get(form_name_key({ part_of_speech, position })) ?? ''
			forms.push({ id, stem, part_of_speech, form: name, ...features })
		}
	}

	return forms

	function decode_features_if_any({ lexicon_row, lexical_feature_map }: {
		lexicon_row: DbRowLexicon
		lexical_feature_map: LexicalFeatureMap
	}): Pick<TargetFormResult, 'features'> {
		const features = decode_lexicon_features({ lexicon_row, lexical_feature_map })
		return Object.keys(features).length ? { features } : {}
	}

	function derive_stem({ base_stem, constituents }: { base_stem: string; constituents: string }): string {
		if (!constituents) {
			return base_stem
		}

		const constituent = constituents.split('[')[0] ?? ''

		return `${base_stem} ${constituent}`
	}

	function trim_pipes(encoded_forms: string): string {
		const PIPE_IN_FRONT_OR_REAR = /^\||\|$/

		return encoded_forms.replace(PIPE_IN_FRONT_OR_REAR, '')
	}

	function is_match(form: string): boolean {
		if (form.toLowerCase() === word.toLowerCase()) {
			return true
		}

		if (!word.includes('%')) {
			return false
		}

		const constructed_re = new RegExp(word.replaceAll('%', '.*'))

		return constructed_re.test(form)
	}
}

function chunk<T>({ items, size }: { items: T[], size: number }): T[][] {
	return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size))
}

type DbRowFormName = {
	part_of_speech: string
	position: number
	name: string
}

function form_name_key({ part_of_speech, position }: Pick<DbRowFormName, 'part_of_speech' | 'position'>): string {
	return `${part_of_speech}|${position}`
}
