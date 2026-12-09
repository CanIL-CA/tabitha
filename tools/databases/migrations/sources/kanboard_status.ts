import { BIBLE_BOOKS } from '@tabitha/domain/source'
import { create_logger } from '../log'

const log = create_logger('Verse status')

export type SourceStatus = 'Not Started' | 'Initial Analysis in Progress' | 'Initial Analysis Complete' | 'Final Review in Progress' | 'Ready to Translate'

export type VerseRange = {
	type: string
	id_primary: string
	id_secondary: string
	id_tertiary_start: number | null
	id_tertiary_end: number | null
}

export type VerseStatusRecord = {
	range: VerseRange
	status: SourceStatus
}

/** One card on the encoding team's Kanboard board. Its title names the passage, e.g. "Romans 1:1-16". */
export type KanboardCard = {
	title: string
	column: string
}

type KanboardConfig = {
	url: string
	project_id: number
	username: string
	token: string
}

/**
 * A card's column is its stage, whether the card is open or closed. Passages finished before the
 * board existed are closed cards in Complete.
 */
const STATUS_BY_COLUMN: Record<string, SourceStatus> = {
	'Uncategorized': 'Not Started',
	'Stack': 'Not Started',
	'Drafter': 'Initial Analysis in Progress',
	'Reviewer': 'Initial Analysis in Progress',
	'Checker': 'Initial Analysis in Progress',
	'Zoho to ParaText': 'Initial Analysis in Progress',
	'Consultant': 'Initial Analysis in Progress',
	'Consultant (Low Priority)': 'Initial Analysis in Progress',
	'Consultant Review': 'Initial Analysis in Progress',
	'Phase 1 Sign-off': 'Initial Analysis Complete',
	'Holding': 'Initial Analysis Complete',
	'Phase 2': 'Initial Analysis Complete',
	'Phase 3 Polishing': 'Final Review in Progress',
	'Polish 2nd Language': 'Final Review in Progress',
	'Complete': 'Ready to Translate',
}

const BOOK_NAMES = new Set(Object.values(BIBLE_BOOKS))

/** Reads every card, open and closed, from Kanboard and turns them into verse statuses. */
export async function load_verse_statuses(): Promise<VerseStatusRecord[]> {
	const config = kanboard_config()

	log.step(`Reading verse status from Kanboard project ${config.project_id}...`)
	const { verse_statuses, skipped, duplicated } = to_verse_statuses(await fetch_cards(config))

	if (skipped.length > 0) {
		log.warn(`Skipped ${skipped.length} card(s) whose title isn't a Bible passage: ${quote_all(skipped)}`)
	}
	if (duplicated.length > 0) {
		log.warn(`More than one card has the title ${quote_all(duplicated)}. The newest card's column wins; close or retitle the extra card in Kanboard.`)
	}
	log.success(`Read the status of ${verse_statuses.length} passages from Kanboard.`)

	return verse_statuses
}

/** Throws before any long work starts when the Kanboard token isn't set. */
export function kanboard_config(): KanboardConfig {
	const { KANBOARD_URL, KANBOARD_PROJECT_ID, KANBOARD_USERNAME, KANBOARD_TOKEN } = process.env

	if (!KANBOARD_URL || !KANBOARD_PROJECT_ID || !KANBOARD_USERNAME) {
		throw new Error('KANBOARD_URL, KANBOARD_PROJECT_ID and KANBOARD_USERNAME must be set (tools/databases/.env).')
	}
	if (!KANBOARD_TOKEN) {
		throw new Error(`KANBOARD_TOKEN must be set in tools/databases/.env.local to read verse status. It's the API token of the Kanboard user ${KANBOARD_USERNAME}.`)
	}

	return { url: KANBOARD_URL, project_id: Number(KANBOARD_PROJECT_ID), username: KANBOARD_USERNAME, token: KANBOARD_TOKEN }
}

/**
 * Fails on a column with no status, so a renamed or new column stops the update instead of
 * quietly marking its passages Not Started. Cards come oldest first, so when two share a title,
 * the newer one's status is applied last and wins.
 */
export function to_verse_statuses(cards: KanboardCard[]): { verse_statuses: VerseStatusRecord[], skipped: string[], duplicated: string[] } {
	const unmapped_columns = [...new Set(cards.map(card => card.column))].filter(column => !Object.hasOwn(STATUS_BY_COLUMN, column))
	if (unmapped_columns.length > 0) {
		throw new Error(`Kanboard has cards in column(s) with no verse status: ${unmapped_columns.map(column => `"${column}"`).join(', ')}. Add them to STATUS_BY_COLUMN in migrations/sources/kanboard_status.ts.`)
	}

	const parsed_cards = cards.map(card => ({ card, range: parse_verse_range(card.title) }))

	return {
		verse_statuses: parsed_cards.flatMap(({ card, range }) => range ? [{ range, status: STATUS_BY_COLUMN[card.column] }] : []),
		skipped: parsed_cards.filter(({ range }) => !range).map(({ card }) => card.title),
		duplicated: Object.entries(Object.groupBy(cards, card => card.title.trim())).filter(([, same_title]) => same_title!.length > 1).map(([title]) => title),
	}
}

function quote_all(titles: string[]): string {
	return titles.map(title => `"${title}"`).join(', ')
}

/**
 * Accepts "John 3", "Genesis 1:1-10" and "Jude 1-8" (a one-chapter book). Returns nothing for a
 * title that isn't a passage of a canonical book, such as a test card.
 */
function parse_verse_range(title: string): VerseRange | undefined {
	const match = title.trim().match(/^([\dA-Za-z\s]+?)\s*(\d*):?\s*(?:(\d+)-(\d+))?$/)
	if (!match) return undefined

	const [, book, chapter, verse_start, verse_end] = match
	// Kanboard says "Psalm 23", the Sources table says "Psalms"
	const id_primary = book.trim() === 'Psalm' ? 'Psalms' : book.trim()
	if (!BOOK_NAMES.has(id_primary)) return undefined

	return {
		type: 'Bible',
		id_primary,
		id_secondary: chapter || '1',
		id_tertiary_start: verse_start ? parseInt(verse_start) : null,
		id_tertiary_end: verse_end ? parseInt(verse_end) : null,
	}
}

type Column = { id: number | string, title: string }
type Task = { id: number | string, title: string, column_id: number | string }

async function fetch_cards(config: KanboardConfig): Promise<KanboardCard[]> {
	const project_id = config.project_id
	const [columns, open_tasks, closed_tasks] = await Promise.all([
		call_kanboard<Column[]>({ config, method: 'getColumns', params: { project_id } }),
		call_kanboard<Task[]>({ config, method: 'getAllTasks', params: { project_id, status_id: 1 } }),
		call_kanboard<Task[]>({ config, method: 'getAllTasks', params: { project_id, status_id: 0 } }),
	])

	// Kanboard returns ids as numbers or strings depending on its database
	const column_titles = new Map(columns.map(column => [String(column.id), column.title]))
	return open_tasks.concat(closed_tasks).sort((a, b) => Number(a.id) - Number(b.id)).map(task => ({ title: task.title, column: column_titles.get(String(task.column_id)) ?? `(unknown column id ${task.column_id})` }))
}

// https://docs.kanboard.org/v1/api/
async function call_kanboard<T>({ config, method, params }: {
	config: KanboardConfig
	method: string
	params: object
}): Promise<T> {
	const response = await fetch(config.url, {
		method: 'POST',
		headers: { 'Authorization': `Basic ${btoa(`${config.username}:${config.token}`)}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ jsonrpc: '2.0', method, id: 1, params }),
	})
	if (!response.ok) {
		throw new Error(`Kanboard ${method} failed: HTTP ${response.status}${response.status === 401 ? ' (check KANBOARD_USERNAME and KANBOARD_TOKEN)' : ''}`)
	}

	const body = await response.json() as { result?: T, error?: { message: string } }
	if (body.error) throw new Error(`Kanboard ${method} failed: ${body.error.message}`)
	if (body.result === false || body.result === null || body.result === undefined) {
		throw new Error(`Kanboard ${method} returned nothing: does ${config.username} have access to project ${config.project_id}?`)
	}

	return body.result
}
