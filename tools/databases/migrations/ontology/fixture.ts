import { $ } from 'bun'
import { existsSync } from 'node:fs'
import { FULL_COPIES_BUCKET, full_copy_key, ONTOLOGY_CHANGE_TABLES } from '../backup/databases'
import { create_logger } from '../log'

const log = create_logger('Ontology Fixture')

// Concept details lists a concept's examples, filtered by source, so every concept keeps some of each source.
// The rest of the 677,839 rows are nearly all of the snapshot's size and no test reads them.
const EXAMPLES_PER_CONCEPT_AND_SOURCE = 10

/**
 * Derives the smaller Ontology snapshot that local dev and CI pin (manifest.json's pinned_snapshots)
 * from the nightly backup's full copy of the same version, keeping a sample of Exhaustive_Examples.
 * `Concepts.occurrences` keeps the full counts, so a concept can show more occurrences than examples.
 * The fixture is public, so its change tables are empty. The full copy is private: this needs a Cloudflare login.
 * Upload the result with `wrangler r2 object put`; `r2:push` skips a file the manifest already lists.
 */
async function build_fixture({ version }: {
	version: string
}): Promise<void> {
	const fixture_file = `snapshots/${fixture_filename({ version })}`

	const key = full_copy_key({ database: 'Ontology', version })
	// Hidden, so `r2:push` never offers to publish it
	const full_copy_path = `raw/.${key}`

	if (!existsSync(full_copy_path)) {
		log.step(`Downloading ${key} from ${FULL_COPIES_BUCKET}...`)
		await $`wrangler r2 object get ${FULL_COPIES_BUCKET}/${key} --file ${full_copy_path} --remote`
	}

	log.step(`Emptying the change tables and keeping ${EXAMPLES_PER_CONCEPT_AND_SOURCE} examples per concept and source...`)
	const full_sql = new TextDecoder().decode(Bun.gunzipSync(await Bun.file(full_copy_path).bytes()))
	const public_sql = empty_tables({ sql: full_sql, tables: ONTOLOGY_CHANGE_TABLES })
	await Bun.write(fixture_file, trim_examples({ sql: public_sql, per_concept_and_source: EXAMPLES_PER_CONCEPT_AND_SOURCE }))
	log.step(`Wrote ${fixture_file}`)
}

export function fixture_filename({ version }: {
	version: string
}): string {
	return `Ontology_${version}_fixture.tabitha.sqlite.sql`
}

/**
 * Drops every row of the given tables from a D1 export and keeps the tables themselves. Like
 * `trim_examples`, it relies on the export writing one INSERT per line.
 */
export function empty_tables({ sql, tables }: {
	sql: string
	tables: readonly string[]
}): string {
	const lines = sql.split('\n')

	// A renamed table should stop the fixture, not slip into it under its new name.
	const missing = tables.filter(table => !lines.some(line => new RegExp(`^CREATE TABLE "?${table}"? ?\\(`).test(line)))
	if (missing.length > 0) throw new Error(`The export has no table named ${missing.join(', ')}.`)

	return lines.filter(line => !tables.some(table => line.startsWith(`INSERT INTO "${table}" `))).join('\n')
}

const EXAMPLE_INSERT_PREFIX = 'INSERT INTO "Exhaustive_Examples" '

// A D1 export writes one INSERT per line (newlines inside text are char(10) calls), starting with the
// columns concept_stem, concept_sense, concept_part_of_speech and ref_type as quoted strings.
const EXAMPLE_KEY = /VALUES\(('(?:[^']|'')*','(?:[^']|'')*','(?:[^']|'')*','(?:[^']|'')*'),/

/**
 * Drops every Exhaustive_Examples row past the first `per_concept_and_source` of its concept and
 * source, in file order, and leaves every other line of the export as it is. Working on the export's
 * own text keeps the fixture in the format every SQLite version can load: `sqlite3 .dump` writes
 * `unistr()` for control characters, which CI's older sqlite3 doesn't have.
 */
export function trim_examples({ sql, per_concept_and_source }: {
	sql: string
	per_concept_and_source: number
}): string {
	const kept_per_key = new Map<string, number>()

	return sql
		.split('\n')
		.filter(line => {
			if (!line.startsWith(EXAMPLE_INSERT_PREFIX)) return true

			const key = line.match(EXAMPLE_KEY)?.[1]
			if (key === undefined) throw new Error(`Unrecognized Exhaustive_Examples row: ${line.slice(0, 200)}`)

			const kept = kept_per_key.get(key) ?? 0
			kept_per_key.set(key, kept + 1)
			return kept < per_concept_and_source
		})
		.join('\n')
}

if (import.meta.main) {
	const version = Bun.argv[2]
	if (!version) throw new Error('Usage: bun migrations/ontology/fixture.ts <version>, e.g. 3-0-9533')
	await build_fixture({ version })
	log.summary()
}
