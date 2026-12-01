import Database from 'bun:sqlite'
import { basename } from 'path'
import { create_logger } from '../log'

const log = create_logger('Sources migration')

export function migrate_source_texts({ tabitha_sources_db, tbta_sources_from_input }: {
	tabitha_sources_db: Database
	tbta_sources_from_input: string[]
}) {
	log.step(`Prepping Sources table in ${tabitha_sources_db.filename}...`)
	tabitha_sources_db.run(`
		CREATE TABLE IF NOT EXISTS Sources (
			'type', -- e.g., Bible, Grammar Introduction, Community Development Texts
			'id_primary', -- for Bible, this would hold the book name, e.g., Genesis
			'id_secondary', -- for Bible, this would hold the chapter, e.g., 1
			'id_tertiary', -- for Bible, this would hold the verse, e.g., 1
			'phase_1_encoding',
			'semantic_encoding',
			'status',
			'notes'
		)
	`)

	tbta_sources_from_input.map(tbta_source_from_input => {
		log.step(`Extracting relevant table names from ${tbta_source_from_input}...`)
		const tbta_db = new Database(tbta_source_from_input, { readwrite: true, create: false }) // raw/Bible_YYYY-MM-DD.tbta.sqlite
		// Safely extract just the source identity prefix out of the filename (i.e. 'raw/Bible_YYYY-MM-DD...' -> 'Bible')
		const tbta_source_name = basename(tbta_source_from_input).split('_')[0]

		// Only this source's rows are being replaced this run -- other types' rows (left untouched
		// since their raw input didn't change) must survive when tabitha_sources_db was copied
		// forward from a prior run's output.
		tabitha_sources_db.run('DELETE FROM Sources WHERE type = ?', [tbta_source_name])

		// https://bun.sh/docs/api/sqlite#reference
		const tbta_source_tablenames = tbta_db.query<{ name: string }, []>(`
			SELECT name
			FROM sqlite_master
			WHERE type = 'table'
				AND name != 'Version'
		`).all().map(({ name }) => name)

		type SourceRow = {
			Source: string
			Reference: string
			Verse: string
			AnalyzedVerse: string
			Notes: string
		}
		const rows_by_table = tbta_source_tablenames.map(tbta_table_name => ({
			tbta_table_name,
			// Map the raw TBTA data rows into our normalized schema
			rows: tbta_db.query<SourceRow, []>(`
				SELECT '${tbta_source_name}' AS Source, Reference, Verse, AnalyzedVerse, Notes
				FROM '${tbta_table_name}'
			`).all().filter(({ Reference }) => !!Reference).map(clean_row),
		}))

		// A mistyped reference in a TBTA export can put a blank placeholder beside another reference's real
		// row (GrammarIntroduction's "Clauses 1:11", meant to be "Clauses 1:111"). A blank row is kept only
		// when it's the reference's sole row, since an unencoded verse is a real, navigable verse.
		const all_rows = rows_by_table.flatMap(({ rows }) => rows)
		const references_with_content = new Set(all_rows.filter(row => !is_blank(row)).map(row => row.reference))
		const kept_blank_references = new Set<string>()

		for (const { tbta_table_name, rows } of rows_by_table) {
			log.step(`Transforming data from ${tbta_table_name} and inserting into ${tabitha_sources_db.filename}...`)
			let inserted = 0

			for (const [index, row] of rows.entries()) {
				const { type, reference, id_primary, id_secondary, id_tertiary, phase_1_encoding, semantic_encoding, notes } = row

				if (is_blank(row)) {
					if (references_with_content.has(reference) || kept_blank_references.has(reference)) {
						log.warn(`Skipping a blank duplicate row for ${reference} in ${tbta_table_name}.`)
						continue
					}
					kept_blank_references.add(reference)
				}

				tabitha_sources_db.run(`
					INSERT INTO Sources
					VALUES (?, ?, ?, ?, ?, ?, '', ?)
				`, [type, id_primary, id_secondary, id_tertiary, phase_1_encoding, semantic_encoding, notes])
				inserted++

				log.progress(`${id_primary} ${id_secondary}:${id_tertiary}`, index + 1, rows.length)
			}

			log.finish_progress()
			log.info(`${inserted.toLocaleString()} rows inserted from ${tbta_table_name}`)
		}

		// close(true) rather than close(): the default is sqlite3_close_v2, which only releases the
		// connection once every statement (including the ones .query() caches) is finalized or
		// garbage collected. Windows holds a real file lock until that actually happens, so a
		// deferred release can still block deleting this file. true finalizes and closes immediately.
		tbta_db.close(true)
	})
}

type CleanRow = {
	type: string
	reference: string
	id_primary: string
	id_secondary: string | number
	id_tertiary: string | number
	phase_1_encoding: string
	semantic_encoding: string
	notes: string
}

function clean_row({ Source, Reference, Verse, AnalyzedVerse, Notes }: { Source: string, Reference: string, Verse: string, AnalyzedVerse: string, Notes: string }): CleanRow {
	// Extract Book, Chapter, and Verse integers out of legacy reference strings -> (e.g. "Daniel 3:9" -> ["Daniel", "3", "9"])
	const [, id_primary, id_secondary, id_tertiary] = /(.*) (\d+):(\d+)/.exec(Reference) ?? [undefined, '', 0, 0]

	// As of Jul '26, TBTA is allowing whitespace garbage in, so these defensive techniques are being used to clean the data up before entering Tabitha's tables.
	return {
		type: Source,
		reference: Reference,
		id_primary,
		id_secondary,
		id_tertiary,
		phase_1_encoding: (Verse ?? '').trim(),
		semantic_encoding: AnalyzedVerse ?? '',
		notes: (Notes ?? '').replace(/\r/g, '').trim(),
	}
}

function is_blank({ phase_1_encoding, semantic_encoding, notes }: CleanRow): boolean {
	return !phase_1_encoding && !semantic_encoding && !notes
}