import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { get_concepts } from '#lib/server/ontology.js'
import { decode_categorization_for_update, encode_categorization } from '#lib/transformers.js'
import type { Concept, DbRowConcept, ConceptCreateData, ConceptUpdateData, StemSense } from '#lib/types.js'
import type { ConceptKey, PartOfSpeech } from '@tabitha/types'

export async function get_concept_for_update({ db, concept_key }: { db: D1DatabaseSession, concept_key: ConceptKey }): Promise<ConceptUpdateData | null> {
	const sql = `
		SELECT *
		FROM Concepts
		WHERE stem = ? AND sense = ? AND part_of_speech = ?
	`

	const { stem, sense, part_of_speech } = concept_key
	const result = await db.prepare(sql).bind(stem, sense, part_of_speech).first<DbRowConcept>()
	if (!result) {
		return null
	}

	const { level, gloss, brief_gloss, categorization, curated_examples } = result
	return {
		...concept_key,
		level,
		gloss,
		brief_gloss,
		categories: decode_categorization_for_update({ part_of_speech, categorization }),
		curated_examples,
	}
}

export async function update_concept({ db, data }: { db: D1DatabaseSession, data: ConceptUpdateData }) {
	const sql = `
		UPDATE Concepts
		SET level = ?, gloss = ?, brief_gloss = ?, categorization = ?, curated_examples = ?
		WHERE stem = ? AND sense = ? AND part_of_speech = ?
	`

	const { stem, sense, part_of_speech, level, gloss, brief_gloss, categories, curated_examples } = data
	const categorization = encode_categorization({ part_of_speech, categories })

	await db.prepare(sql).bind(level, gloss, brief_gloss, categorization, curated_examples, stem, sense, part_of_speech).run()
}

// Includes creates that are suggested or approved but not yet applied, since they have no Concepts row yet
type GetStemSensesOptions = {
	readonly db: D1DatabaseSession
	readonly stem: string
	readonly part_of_speech: PartOfSpeech
}

type DbStemSense = Omit<StemSense, 'change_id'> & {
	change_id: number | null
}

export async function get_stem_senses({ db, stem, part_of_speech }: GetStemSensesOptions): Promise<StemSense[]> {
	const sql = `
		SELECT sense, gloss, 'in ontology' AS status, NULL AS change_id
		FROM Concepts
		WHERE stem = ? AND part_of_speech = ?
		UNION ALL
		SELECT concept_sense, COALESCE(json_extract(data, '$.gloss.value'), ''), status, id
		FROM Changes
		WHERE action = 'create' AND status IN ('suggested', 'approved') AND concept_stem = ? AND concept_part_of_speech = ?
		ORDER BY sense
	`

	const { results } = await db.prepare(sql).bind(stem, part_of_speech, stem, part_of_speech).all<DbStemSense>()
	return results.map(({ change_id, ...stem_sense }) => change_id === null ? stem_sense : { ...stem_sense, change_id })
}

export async function create_concept({ db, data }: { db: D1DatabaseSession, data: ConceptCreateData }) {
	// The new concept needs its id set according to its position in the list of concepts sorted by TBTA's custom sorting sequence.
	// All other concepts below it in the order need to have their id incremented to make room for the new concept.
	const new_id = await find_concept_position({ db, data }) + 1 // +1 because ids are 1-based

	const update_sql = `
		UPDATE CONCEPTS SET id = id + 1
		WHERE part_of_speech = ? AND id >= ?
	`
	await db.prepare(update_sql).bind(data.part_of_speech, new_id).run()

	const insert_sql = `
		INSERT INTO Concepts (id, stem, sense, part_of_speech, level, gloss, brief_gloss, categorization, curated_examples, note, occurrences)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, "", 0)
	`

	const { stem, sense, part_of_speech, level, gloss, brief_gloss, categories, curated_examples } = data
	const categorization = encode_categorization({ part_of_speech, categories })

	await db.prepare(insert_sql)
		.bind(new_id, stem, sense, part_of_speech, level, gloss, brief_gloss, categorization, curated_examples)
		.run()
}

// TBTA's custom sorting sequence. Characters not in this sequence are ignored in sorting. It is case-insensitive
const SORTING_SEQUENCE = '-0123456789abcdefghijklmnopqrstuvwxyz'
const SORTING_RANK = new Map(SORTING_SEQUENCE.split('').map((char, index) => [char, index]))

/**
 * Compares two stems according to TBTA's custom sorting sequence.
 * Returns a negative number if a < b, positive if a > b, and 0 if equal.
 */
export function compare_stems({ a, b }: { a: string, b: string }): number {
	let a_index = 0, b_index = 0

	while (true) {
		a_index = next_ranked_index({ text: a, from: a_index })
		b_index = next_ranked_index({ text: b, from: b_index })

		const a_ended = a_index >= a.length
		const b_ended = b_index >= b.length
		if (a_ended && b_ended) return 0
		if (a_ended) return -1
		if (b_ended) return 1

		const a_rank = SORTING_RANK.get(a[a_index])!
		const b_rank = SORTING_RANK.get(b[b_index])!
		if (a_rank !== b_rank) return a_rank - b_rank

		a_index++
		b_index++
	}
}

function next_ranked_index({ text, from }: { text: string, from: number }): number {
	let index = from
	while (index < text.length && !SORTING_RANK.has(text[index])) index++
	return index
}

async function find_concept_position({ db, data }: { db: D1DatabaseSession, data: ConceptKey }): Promise<number> {
	const concepts = await get_concepts(db)({ q: '*', category: data.part_of_speech, scope: 'stems' })

	const new_stem_lower = data.stem.toLowerCase()
	const position = concepts.findIndex(({ stem }: Concept) => compare_stems({ a: stem.toLowerCase(), b: new_stem_lower }) > 0)
	return position >= 0 ? position : concepts.length
}