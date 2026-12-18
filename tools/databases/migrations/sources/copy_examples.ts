import Database from 'bun:sqlite'
import { join } from 'path'
import { strip_jsonc_comments } from '@tabitha/domain/patterns'
import { SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import { execute_file, export_to_sqlite, parse_target, query_remote, read_ontology_database_name, type OntologyTarget } from '../ontology/live'
import { BUMP_PATCH_SQL } from '../ontology/rules'
import { create_logger } from '../log'

// One-time: moves the examples out of the Ontology (#359). Delete this file once the release is out.
const log = create_logger('Copy examples to Sources')

const CONFIG_PATH = join(import.meta.dir, '../../../../apps/sources/wrangler.jsonc')
const LOAD_CHUNK_BYTES = 4_000_000

// Enough to tell whether a book's examples all arrived, without downloading them to compare.
export const BOOK_TOTALS_SQL = `
	SELECT
		ref_id_primary,
		COUNT(*) AS examples,
		SUM(ref_id_secondary * 1000 + ref_id_tertiary) AS reference_total,
		SUM(length(concept_stem) + length(concept_sense) + length(concept_part_of_speech) + length(context_json)) AS characters
	FROM Exhaustive_Examples
`

export type BookTotals = {
	ref_id_primary: number
	examples: number
	reference_total: number
	characters: number
}

/**
 * Copies each source text's examples from the Ontology into that text's own database, one book at a
 * time. Books that already match are skipped, so a run that failed partway can simply be run again.
 */
async function copy_examples(target: OntologyTarget): Promise<void> {
	const ontology_name = await read_ontology_database_name(target)
	const work_path = `raw/.sources-examples-${target}`

	log.step(`Exporting ${ontology_name} (${target})...`)
	await export_to_sqlite({ database_name: ontology_name, sql_path: `${work_path}.sql`, sqlite_path: `${work_path}.sqlite` })
	const db_ontology = new Database(`${work_path}.sqlite`, { readonly: true })
	const rules_version = read_rules_version(db_ontology)

	const config_text = await Bun.file(CONFIG_PATH).text()
	for (const text of SOURCE_TEXTS) {
		await copy_text({ db_ontology, text, database_name: sources_database_name({ config_text, text }), rules_version, work_path })
	}
	db_ontology.close(true)
}

async function copy_text({ db_ontology, text, database_name, rules_version, work_path }: {
	db_ontology: Database
	text: SourceText
	database_name: string
	rules_version: number
	work_path: string
}): Promise<void> {
	const expected = read_book_totals({ db_ontology, text })
	if (expected.length === 0) throw new Error(`The Ontology has no examples for ${text}.`)

	const find_unmatched_books = async () => unmatched_books({
		expected,
		actual: await query_remote<BookTotals>({ database_name, query: `${BOOK_TOTALS_SQL} GROUP BY ref_id_primary` }),
	})

	const books = await find_unmatched_books()
	log.step(`${database_name}: copying ${books.length} of ${expected.length} books...`)
	for (const [index, book] of books.entries()) {
		for (const chunk of split_into_chunks({ sql: replace_book_sql({ db_ontology, text, book }), max_bytes: LOAD_CHUNK_BYTES })) {
			const chunk_file = `${work_path}.load.sql`
			await Bun.write(chunk_file, chunk)
			await execute_file({ database_name, file: chunk_file })
		}
		log.progress(`book ${book}`, index + 1, books.length)
	}
	log.finish_progress()

	const still_unmatched = await find_unmatched_books()
	if (still_unmatched.length > 0) throw new Error(`${database_name} doesn't match the Ontology for book(s) ${still_unmatched.join(', ')}. Run this again to copy just those.`)

	const [{ unmarked }] = await query_remote<{ unmarked: number }>({ database_name, query: count_unmarked_verses_sql(rules_version) })
	if (books.length > 0 || unmarked > 0) {
		const finish_file = `${work_path}.finish.sql`
		await Bun.write(finish_file, finish_copy_sql(rules_version))
		await execute_file({ database_name, file: finish_file })
	}

	const example_count = expected.reduce((total, { examples }) => total + examples, 0)
	log.success(`${database_name} has all ${example_count.toLocaleString()} of ${text}'s examples.`)
}

/** The database production binds for `text`, from the top level of apps/sources/wrangler.jsonc. */
export function sources_database_name({ config_text, text }: {
	config_text: string
	text: SourceText
}): string {
	const config = JSON.parse(strip_jsonc_comments(config_text)) as { d1_databases?: { binding: string, database_name: string }[] }
	const name = config.d1_databases?.find(entry => entry.binding === `DB_Sources_${text}`)?.database_name
	if (!name) throw new Error(`No d1_databases entry with binding "DB_Sources_${text}" in the sources wrangler config.`)
	return name
}

export function read_book_totals({ db_ontology, text }: {
	db_ontology: Database
	text: SourceText
}): BookTotals[] {
	return db_ontology.query<BookTotals, [string]>(`${BOOK_TOTALS_SQL} WHERE ref_type = ? GROUP BY ref_id_primary`).all(text)
}

/** The version of the complex concept insertion rules the Ontology's examples were built with. */
export function read_rules_version(db_ontology: Database): number {
	const row = db_ontology.query<{ rules_version: number | null }, []>('SELECT ComplexConceptInsertionRulesVersion AS rules_version FROM Properties').get()
	if (!row?.rules_version) throw new Error("Couldn't read the Ontology's complex concept rules version.")
	return row.rules_version
}

export function count_unmarked_verses_sql(rules_version: number): string {
	return `SELECT COUNT(*) AS unmarked FROM Sources WHERE examples_rules_version IS NOT ${rules_version}`
}

/**
 * SQL that marks every verse's examples as up to date, and raises the patch version, so that TBTA
 * offers the examples to someone who already has this text.
 */
export function finish_copy_sql(rules_version: number): string {
	return `UPDATE Sources SET examples_rules_version = ${rules_version};\n${BUMP_PATCH_SQL.trim()}\n`
}

/** Books whose examples differ, including any that only one side has. */
export function unmatched_books({ expected, actual }: {
	expected: BookTotals[]
	actual: BookTotals[]
}): number[] {
	const expected_by_book = new Map(expected.map(book => [book.ref_id_primary, book]))
	const actual_by_book = new Map(actual.map(book => [book.ref_id_primary, book]))
	const all_books = [...new Set([...expected_by_book.keys(), ...actual_by_book.keys()])]

	return all_books.filter(id => {
		const wanted = expected_by_book.get(id)
		const found = actual_by_book.get(id)
		return wanted?.examples !== found?.examples || wanted?.reference_total !== found?.reference_total || wanted?.characters !== found?.characters
	})
}

/** SQL that replaces a book's examples in the text's own database with the Ontology's. */
export function replace_book_sql({ db_ontology, text, book }: {
	db_ontology: Database
	text: SourceText
	book: number
}): string {
	const inserts = db_ontology.query<{ statement: string }, [string, number]>(`
		SELECT 'INSERT INTO Exhaustive_Examples VALUES(' || concat_ws(',',
			quote(concept_stem), quote(concept_sense), quote(concept_part_of_speech),
			ref_id_primary, ref_id_secondary, ref_id_tertiary,
			quote(context_json)
		) || ');' AS statement
		FROM Exhaustive_Examples
		WHERE ref_type = ? AND ref_id_primary = ?
		ORDER BY rowid
	`).all(text, book)

	return [`DELETE FROM Exhaustive_Examples WHERE ref_id_primary = ${book};`, ...inserts.map(({ statement }) => statement)].join('\n')
}

/**
 * Cuts SQL into pieces of about `max_bytes`, only ever between INSERT statements so every piece is
 * valid SQL on its own. D1 runs one batch at a time per database, so short batches let the app's
 * queries in between.
 */
export function split_into_chunks({ sql, max_bytes }: {
	sql: string
	max_bytes: number
}): string[] {
	const chunks: string[] = []
	let current: string[] = []
	let current_bytes = 0

	for (const line of sql.split('\n')) {
		if (current_bytes >= max_bytes && line.startsWith('INSERT INTO ')) {
			chunks.push(current.join('\n'))
			current = []
			current_bytes = 0
		}
		current.push(line)
		current_bytes += line.length + 1
	}
	chunks.push(current.join('\n'))
	return chunks
}

if (import.meta.main) {
	await copy_examples(parse_target(Bun.argv[2]))
	log.summary()
}
