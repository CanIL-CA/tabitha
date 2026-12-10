import Database from 'bun:sqlite'
import { SOURCE_TEXTS } from '@tabitha/domain/source'
import { load_examples, UPDATE_OCCURRENCES_SQL } from './exhaustive_examples/load'
import { execute_file, export_to_sqlite, parse_target, read_ontology_database_name, to_d1_importable, type OntologyTarget } from './live'
import { create_logger } from '../log'
import { latest_dated_file } from '../resolve_dated_file'
import { run_sqlite3_for_d1 } from '../sqlite_for_d1'

const log = create_logger('Ontology examples')

const USAGE = 'Usage: bun ontology/examples.ts <production|preview> [raw/Sources_Complex_YYYY-MM-DD.tabitha.sqlite raw/Sources_<text>_YYYY-MM-DD.tabitha.sqlite...]'

// A rebuild that loses more than this share of the live examples usually means Sources failed to load.
const MAX_EXAMPLES_DROP = 0.2

const EXAMPLES_INDEX = 'idx_exhaustive_examples_concept'

// Dropping the old table in the same file that renames the new one keeps the gap without examples
// to one small statement batch, rather than the length of the ~90 MB load before it.
export const SWAP_SQL = `
DROP TABLE Exhaustive_Examples;
ALTER TABLE Exhaustive_Examples_next RENAME TO Exhaustive_Examples;
CREATE INDEX ${EXAMPLES_INDEX} ON Exhaustive_Examples (concept_stem, concept_sense, concept_part_of_speech);
UPDATE Concepts SET occurrences = 0;
${UPDATE_OCCURRENCES_SQL.trim()};
`

/**
 * Rebuilds Exhaustive_Examples and Concepts.occurrences in the live Ontology D1 from every source
 * text's Sources build (one database per text, docs/decisions/0028-per-text-sources-databases.md). The examples are built locally against an export of the target database, loaded beside the
 * live table, then swapped in. occurrences is recounted on the live database itself, so concepts
 * created since the export are counted too.
 */
export async function rebuild_examples({ target, sources_files, sources_complex_file }: {
	target: OntologyTarget
	sources_files: string[]
	sources_complex_file: string
}): Promise<void> {
	const database_name = await read_ontology_database_name(target)
	const work_path = `raw/.ontology-examples-${target}`
	const sqlite_path = `${work_path}.sqlite`

	log.step(`Exporting ${database_name} (${target})...`)
	await export_to_sqlite({ database_name, sql_path: `${work_path}.sql`, sqlite_path })

	const db_ontology = new Database(sqlite_path, { readwrite: true, create: false })
	const live_count = count_examples(db_ontology)

	const db_sources = sources_files.map(file => new Database(file, { readonly: true }))
	const db_sources_complex = new Database(sources_complex_file, { readonly: true })
	await load_examples({ db_ontology, db_sources, db_sources_complex })
	db_sources.forEach(db => db.close(true))
	db_sources_complex.close(true)

	const rebuilt_count = count_examples(db_ontology)
	const problem = examples_drop_problem({ live_count, rebuilt_count })
	if (problem) {
		db_ontology.close(true)
		throw new Error(`${problem} Nothing was written to ${database_name}.`)
	}

	// Renamed locally so the dump creates and fills Exhaustive_Examples_next; the index is dropped
	// first so its name stays free for the swap to recreate on the renamed table.
	db_ontology.run(`DROP INDEX IF EXISTS ${EXAMPLES_INDEX}`)
	db_ontology.run('ALTER TABLE Exhaustive_Examples RENAME TO Exhaustive_Examples_next')
	db_ontology.close(true)

	const dump = await run_sqlite3_for_d1([sqlite_path, '.dump Exhaustive_Examples_next'])
	const swap_file = `${work_path}.swap.sql`
	await Bun.write(swap_file, SWAP_SQL)

	// D1 runs one batch at a time per database, so one 90 MB import would leave every query waiting
	// (and most of them failing) for its whole length; short batches let the app's queries in between.
	const chunks = split_into_chunks({ sql: `DROP TABLE IF EXISTS Exhaustive_Examples_next;\n${to_d1_importable(dump)}`, max_bytes: LOAD_CHUNK_BYTES })
	log.step(`Loading ${rebuilt_count.toLocaleString()} examples (live: ${live_count.toLocaleString()}) into Exhaustive_Examples_next on ${database_name} in ${chunks.length} batches...`)
	for (const [index, chunk] of chunks.entries()) {
		const chunk_file = `${work_path}.load-${index}.sql`
		await Bun.write(chunk_file, chunk)
		await execute_file({ database_name, file: chunk_file })
		log.progress(`batch ${index + 1}`, index + 1, chunks.length)
	}
	log.finish_progress()

	log.step(`Swapping the new examples into ${database_name} and recounting occurrences...`)
	await execute_file({ database_name, file: swap_file })
}

const LOAD_CHUNK_BYTES = 4_000_000

/**
 * Cuts a dump into pieces of about `max_bytes`, only ever between INSERT statements so every piece
 * is valid SQL on its own. The leading CREATE TABLE stays with the first piece.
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

export function examples_drop_problem({ live_count, rebuilt_count }: {
	live_count: number
	rebuilt_count: number
}): string | null {
	if (rebuilt_count === 0) return 'The rebuild produced no examples.'
	if (live_count === 0) return null

	const drop = (live_count - rebuilt_count) / live_count
	if (drop <= MAX_EXAMPLES_DROP) return null
	return `The rebuild has ${(drop * 100).toFixed(1)}% fewer examples than the live database (${live_count.toLocaleString()} -> ${rebuilt_count.toLocaleString()}).`
}

function count_examples(db: Database): number {
	return db.query<{ count: number }, []>('SELECT COUNT(*) AS count FROM Exhaustive_Examples').get()?.count ?? 0
}

/**
 * The latest Sources_Complex and Sources_<text> builds in raw/. A concept moving to or from complex on
 * the Ontology website changes none of them, so they're what a rebuild for that alone reads.
 */
function latest_examples_inputs(): { sources_complex_file: string, sources_files: string[] } {
	const families = ['Sources_Complex', ...SOURCE_TEXTS.map(text => `Sources_${text}`)]
	const found = families.map(family => ({ family, file: latest_dated_file({ dir: 'raw', family, ext: 'tabitha.sqlite' }) }))
	const missing = found.filter(({ file }) => !file).map(({ family }) => family)
	if (missing.length > 0) throw new Error(`No ${missing.join(', ')} in raw/ (run "bun run r2:pull -- raw").`)

	const [sources_complex_file, ...sources_files] = found.map(({ file }) => `raw/${file}`)
	log.step(`Rebuilding from the latest builds in raw/: ${[sources_complex_file, ...sources_files].join(', ')}`)
	return { sources_complex_file, sources_files }
}

if (import.meta.main) {
	const [target_arg, ...file_args] = Bun.argv.slice(2)
	if (file_args.length === 1) throw new Error(USAGE)

	const inputs = file_args.length > 0
		? { sources_complex_file: file_args[0], sources_files: file_args.slice(1) }
		: latest_examples_inputs()

	await rebuild_examples({ target: parse_target(target_arg), ...inputs })
	log.summary()
}
