import { $ } from 'bun'
import { Database } from 'bun:sqlite'
import { cp, mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { PREFERRED_AUDIENCE } from '@tabitha/domain/target'
import { create_logger } from './log'
import { download_ontology_backup, read_ontology_version } from './live_ontology_backup'
import { latest_dated_file } from './resolve_dated_file'
import { assert_pinned_release_is_latest, tbta_utils_binary, to_sources_complex } from './tbta_utils'

const log = create_logger('Sources_Complex')

const TBTA_UTILS_INPUTS = ['English', 'Bible', 'Sample'] as const
type TbtaUtilsInput = typeof TBTA_UTILS_INPUTS[number]

/**
 * The latest staged raw/ copy of each database bulk-generate reads. A delivery carries only what
 * changed, so English may well be older than the Bible it's run against.
 */
export function tbta_utils_inputs({ run }: { run: string }): Record<TbtaUtilsInput, string> {
	const found = TBTA_UTILS_INPUTS.map(name => [name, latest_dated_file({ dir: 'raw', family: name, ext: 'tbta.sqlite' })] as const)
	const missing = found.filter(([, file]) => !file).map(([name]) => name)
	if (missing.length > 0) {
		throw new Error(`Generating Sources_Complex for ${run} needs ${missing.join(', ')} in raw/, and there's none (run "bun run r2:pull -- raw").`)
	}

	return Object.fromEntries(found.map(([name, file]) => [name, `raw/${file}`])) as Record<TbtaUtilsInput, string>
}

/**
 * Runs bulk-generate up to Complex Concept Insertion over the whole Bible and writes this run's
 * raw/Sources_Complex_<run>.tabitha.sqlite, which the Ontology examples rebuild reads. Every examples
 * rebuild needs one from its own run, or the complex concept examples lag behind the Bible.
 */
export async function generate_sources_complex({ run }: { run: string }): Promise<string> {
	const inputs = tbta_utils_inputs({ run })
	const sources_complex = `raw/Sources_Complex_${run}.tabitha.sqlite`

	await assert_pinned_release_is_latest()
	const tbta_utils = await tbta_utils_binary()

	// tbta_utils reads English, Bible, Sample and Ontology under those plain names from its working directory.
	const run_dir = await mkdtemp(join(tmpdir(), 'tabitha-sources-complex-'))
	try {
		await Promise.all(TBTA_UTILS_INPUTS.map(async name => await cp(inputs[name], join(run_dir, `${name}.sqlite`))))

		const version = read_ontology_version({ db_path: inputs.English })
		log.step(`Downloading the live Ontology backup ${version}, which ${inputs.English} is mapped to...`)
		await download_ontology_backup({ version, dest: join(run_dir, 'Ontology.sqlite') })

		log.step(`Running tbta-utils bulk-generate up to Complex Concept Insertion with ${Object.values(inputs).join(', ')} (this processes the full Bible and can take ~10 minutes)...`)
		const bulk_generated = join(run_dir, 'bulk-generate.sqlite')
		await $`${tbta_utils} bulk-generate --language English.sqlite --audience-name ${PREFERRED_AUDIENCE['English']} --quit-after ComplexConceptInsertion --output-path ${bulk_generated}`.cwd(run_dir)

		await rm(sources_complex, { force: true })
		to_sources_complex({ bulk_generated, sources_complex })
		assert_complete({ sources_complex, run, run_dir })
	} catch (error) {
		log.warn(`Kept tbta_utils' working directory for inspection (TBTA.log): ${run_dir}`)
		await rm(sources_complex, { force: true })
		throw error
	}

	await rm(run_dir, { recursive: true, force: true })
	return sources_complex
}

// tbta_utils exits 0 even when it fails, and a failing verse silently ends the export there, so
// judge it by its output: every book the previous Sources_Complex covered must still be there.
function assert_complete({ sources_complex, run, run_dir }: { sources_complex: string, run: string, run_dir: string }) {
	const books = complex_books(sources_complex)
	if (books.size === 0) throw new Error(`tbta-utils bulk-generate produced no rows; see TBTA.log in ${run_dir}.`)

	const previous = latest_dated_file({ dir: 'raw', family: 'Sources_Complex', ext: 'tabitha.sqlite', except_run: run })
	if (!previous) return

	const missing = [...complex_books(`raw/${previous}`)].filter(book => !books.has(book))
	if (missing.length > 0) {
		throw new Error(`tbta-utils bulk-generate stopped early: ${missing.length} book(s) from ${previous} are missing (${missing.join(', ')}). See "An error occurred" in TBTA.log in ${run_dir}.`)
	}
}

function complex_books(path: string): Set<string> {
	const db = new Database(path, { readonly: true })
	try {
		return new Set(db.query<{ book: string }, []>('SELECT DISTINCT id_primary AS book FROM Sources').all().map(row => row.book))
	} finally {
		db.close(true)
	}
}
