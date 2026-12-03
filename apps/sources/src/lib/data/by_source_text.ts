import type { D1DatabaseSession } from '@cloudflare/workers-types'
import type { Reference } from '@tabitha/types'
import { find_source_text, type SourceText } from '@tabitha/domain'

/**
 * Runs `lookup` once per source text on that text's own database, over just its references, and
 * returns the results in the order of `references`. A reference to a text outside SOURCE_TEXTS
 * gets `fallback` without touching a database.
 */
export async function lookup_by_source_text<T>({ references, source_db, lookup, fallback }: {
	references: Reference[]
	source_db: (text: SourceText) => D1DatabaseSession
	lookup: (args: { db: D1DatabaseSession, references: Reference[] }) => Promise<T[]>
	fallback: (reference: Reference) => T
}): Promise<T[]> {
	const positions = Map.groupBy(references.keys(), index => find_source_text(references[index].type))
	const results: T[] = references.map(fallback)

	await Promise.all([...positions].map(async ([text, indexes]) => {
		if (!text) return

		const text_results = await lookup({ db: source_db(text), references: indexes.map(index => references[index]) })
		indexes.forEach((index, i) => results[index] = text_results[i])
	}))

	return results
}
