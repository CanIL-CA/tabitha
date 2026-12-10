import type { SqlRunner } from './sql_runner'
import type { SourceStatus, VerseRange, VerseStatusRecord } from './kanboard_status'
import { create_logger } from '../log'
import { CREATE_CHAPTER_STATUS_TABLE } from './schema'

const log = create_logger('Sources migration')

type StatusTally = {
	not_started_count: number
	in_progress_count: number
	initial_complete_count: number
	review_count: number
	ready_count: number
	total_count: number
}

export async function migrate_source_status({ runner, verse_statuses }: {
	runner: SqlRunner
	verse_statuses: VerseStatusRecord[]
}): Promise<void> {
	await update_verse_status({ verse_statuses, runner })

	create_chapter_status_table(runner)
	await populate_chapter_status_table({ runner, verse_statuses })
}

async function update_verse_status({ verse_statuses, runner }: {
	verse_statuses: VerseStatusRecord[]
	runner: SqlRunner
}): Promise<void> {
	log.step('Loading verse statuses into Sources table...')

	// Cards cover only the passages someone has started, so every other verse is Not Started.
	// Resetting first also clears a status whose card was deleted or retitled.
	runner.run(`
		UPDATE Sources
		SET status = 'Not Started'
	`)

	for (const [index, { range, status }] of verse_statuses.entries()) {
		const { type, id_primary, id_secondary, id_tertiary_start, id_tertiary_end } = range

		if (id_tertiary_start && id_tertiary_end) {
			runner.run(`
				UPDATE Sources
				SET status = ?
				WHERE type = ?
					AND id_primary = ?
					AND id_secondary = ?
					AND id_tertiary BETWEEN ? AND ?
			`, [status, type, id_primary, id_secondary, id_tertiary_start, id_tertiary_end])

		} else {
			runner.run(`
				UPDATE Sources
				SET status = ?
				WHERE type = ?
					AND id_primary = ?
					AND id_secondary = ?
			`, [status, type, id_primary, id_secondary])
		}

		log.progress(`${id_primary} ${id_secondary}`, index + 1, verse_statuses.length)
	}

	log.finish_progress()
}

export function create_chapter_status_table(runner: SqlRunner) {
	log.step('Prepping ChapterStatus table...')

	runner.run(CREATE_CHAPTER_STATUS_TABLE)

	runner.run(`
		DELETE FROM ChapterStatus
	`)
}

async function populate_chapter_status_table({ runner, verse_statuses }: {
	runner: SqlRunner
	verse_statuses: VerseStatusRecord[]
}) {
	log.step('Loading chapter statuses into ChapterStatus table...')

	const by_chapter = Map.groupBy(verse_statuses, ({ range: { type, id_primary, id_secondary } }) => JSON.stringify({ type, id_primary, id_secondary }))
	const chapters = Array.from(by_chapter.entries())

	for (const [index, [chapter_ref, statuses]] of chapters.entries()) {
		const status_tally: StatusTally = statuses.reduce((tally, { status }) => tally_status({ tally, status }), {
			not_started_count: 0,
			in_progress_count: 0,
			initial_complete_count: 0,
			review_count: 0,
			ready_count: 0,
			total_count: 0,
		})
		const chapter_status = get_status_from_tally(status_tally)
		const { type, id_primary, id_secondary } = JSON.parse(chapter_ref) as VerseRange

		runner.run(`
			INSERT INTO ChapterStatus
			VALUES (?, ?, ?, ?)
		`, [type, id_primary, id_secondary, chapter_status])

		log.progress(`${id_primary} ${id_secondary}`, index + 1, chapters.length)
	}

	log.finish_progress()

	// A chapter nobody has a card for yet still needs its row: a book's status combines only the
	// rows it has, so a missing chapter would let a half-done book read as Ready to Translate.
	runner.run(`
		INSERT INTO ChapterStatus
		SELECT DISTINCT type, id_primary, id_secondary, 'Not Started'
		FROM Sources
		WHERE NOT EXISTS (
			SELECT 1
			FROM ChapterStatus
			WHERE ChapterStatus.type = Sources.type
				AND ChapterStatus.id_primary = Sources.id_primary
				AND ChapterStatus.id_secondary = Sources.id_secondary
		)
	`)

	function tally_status({ tally, status }: {
		tally: StatusTally
		status: SourceStatus
	}): StatusTally {
		if (status === 'Not Started') {
			tally.not_started_count += 1
		} else if (status === 'Initial Analysis in Progress') {
			tally.in_progress_count += 1
		} else if (status === 'Initial Analysis Complete') {
			tally.initial_complete_count += 1
		} else if (status === 'Final Review in Progress') {
			tally.review_count += 1
		} else if (status === 'Ready to Translate') {
			tally.ready_count += 1
		}
		tally.total_count += 1
		return tally
	}

	function get_status_from_tally(status_tally: StatusTally): SourceStatus {
		const status_count_mapping: [(tally: StatusTally) => boolean, SourceStatus][] = [
			[({ total_count, ready_count }) => total_count === ready_count, 'Ready to Translate'],
			[({ total_count, not_started_count }) => total_count === not_started_count, 'Not Started'],
			[({ not_started_count }) => not_started_count > 0, 'Initial Analysis in Progress'],
			[({ in_progress_count }) => in_progress_count > 0, 'Initial Analysis in Progress'],
			[({ review_count }) => review_count > 0, 'Final Review in Progress'],
			[() => true, 'Initial Analysis Complete'],
		]

		return status_tally ? status_count_mapping.find(([predicate]) => predicate(status_tally))![1] : 'Not Started'
	}
}
