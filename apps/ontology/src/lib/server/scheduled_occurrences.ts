import type { D1DatabaseSession } from '@cloudflare/workers-types'
import type { ConceptKey } from '@tabitha/types'

export type ConceptOccurrences = ConceptKey & { occurrences: number }

type ParseResult = { occurrences: ConceptOccurrences[] } | { error: string }

function is_concept_occurrences(entry: unknown): entry is ConceptOccurrences {
	if (typeof entry !== 'object' || entry === null) return false
	const { stem, sense, part_of_speech, occurrences } = entry as Record<string, unknown>
	return typeof stem === 'string' && typeof sense === 'string' && typeof part_of_speech === 'string'
		&& Number.isInteger(occurrences) && (occurrences as number) > 0
}

/** Sources counts the examples, since only it can read every source text's database. */
export function parse_occurrences_request(body: unknown): ParseResult {
	const occurrences = (body as { occurrences?: unknown } | null)?.occurrences
	if (!Array.isArray(occurrences)) return { error: 'Expected { occurrences: [...] }' }
	// Every source text has examples, so an empty count means Sources read nothing, not that no concept occurs.
	if (occurrences.length === 0) return { error: 'occurrences is empty' }
	if (!occurrences.every(is_concept_occurrences)) return { error: 'Each entry needs a stem, sense, part_of_speech and a positive integer occurrences' }
	return { occurrences }
}

/**
 * Sets every concept's occurrences to the count it was sent, and 0 for a concept it wasn't. Both run in
 * one batch, so a reader never sees the counts half replaced.
 */
export async function replace_occurrences({ db, occurrences }: { db: D1DatabaseSession, occurrences: ConceptOccurrences[] }): Promise<{ counted_concepts: number }> {
	const [, counted] = await db.batch([
		db.prepare('UPDATE Concepts SET occurrences = 0 WHERE occurrences <> 0'),
		db.prepare(`
			UPDATE Concepts
			SET occurrences = Counted.occurrences
			FROM (
				SELECT	value ->> 'stem' AS stem,
							value ->> 'sense' AS sense,
							value ->> 'part_of_speech' AS part_of_speech,
							value ->> 'occurrences' AS occurrences
				FROM json_each(?)
			) AS Counted
			WHERE Concepts.stem = Counted.stem AND Concepts.sense = Counted.sense AND Concepts.part_of_speech = Counted.part_of_speech
		`).bind(JSON.stringify(occurrences)),
	])
	return { counted_concepts: counted.meta.changes }
}
