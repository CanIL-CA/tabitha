import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { get_secondary_ids, get_source_data, get_tertiary_ids } from './read'
import { primary_id_index, primary_id_name } from '@tabitha/domain/source'
import type { Reference } from '@tabitha/types'
import type { NavData } from '#lib/types.ts'

export async function get_nav_data({ db, reference }: { db: D1DatabaseSession, reference: Reference }): Promise<NavData | undefined> {
	const source = await get_source_data({ db, ...reference })
	if (!source) return undefined

	reference.id_primary = source.id_primary	// get the proper capitalization

	const previous = await get_previous_reference({ db, reference })
	const next = await get_next_reference({ db, reference })

	return { previous, current: reference, next }
}

export async function get_previous_reference({ db, reference }: { db: D1DatabaseSession, reference: Reference }): Promise<Reference | null> {
	// try decrementing id_tertiary
	let previous: Reference = {
		...reference,
		id_tertiary: `${Number(reference.id_tertiary) - 1}`,
	}
	if (previous.id_tertiary !== '0' && await get_source_data({ db, ...previous })) {
		return previous
	}

	// try decrementing id_secondary
	const previous_chapter = `${Number(reference.id_secondary) - 1}`
	if (previous_chapter !== '0') {
		previous = {
			...reference,
			id_secondary: previous_chapter,
			id_tertiary: await get_last_verse({ db, book_name: reference.id_primary, chapter: previous_chapter }) || '1',
		}
		if (await get_source_data({ db, ...previous })) {
			return previous
		}
	}

	// try decrementing id_primary (by index)
	const book_index = primary_id_index(reference)
	if (book_index === -1) {
		return null
	}

	const previous_book = primary_id_name({ type: reference.type, index: book_index - 1 })
	if (!previous_book) {
		return null
	}

	const last_chapter = await get_last_chapter({ db, book_name: previous_book }) || '1'
	const last_verse = await get_last_verse({ db, book_name: previous_book, chapter: last_chapter }) || '1'
	previous = {
		...reference,
		id_primary: previous_book,
		id_secondary: last_chapter,
		id_tertiary: last_verse,
	}
	return await get_source_data({ db, ...previous }) ? previous : null
}

export async function get_next_reference({ db, reference }: { db: D1DatabaseSession, reference: Reference }): Promise<Reference | null> {
	// try incrementing id_tertiary
	let next: Reference = {
		...reference,
		id_tertiary: `${Number(reference.id_tertiary) + 1}`,
	}
	if (await get_source_data({ db, ...next })) {
		return next
	}

	// try incrementing id_secondary
	next = {
		...reference,
		id_secondary: `${Number(reference.id_secondary) + 1}`,
		id_tertiary: '1',
	}
	if (await get_source_data({ db, ...next })) {
		return next
	}

	// try incrementing id_primary (by index)
	const book_index = primary_id_index(reference)
	if (book_index === -1) {
		return null
	}

	const next_book = primary_id_name({ type: reference.type, index: book_index + 1 })
	if (!next_book) {
		return null
	}

	next = {
		...reference,
		id_primary: next_book,
		id_secondary: '1',
		id_tertiary: '1',
	}
	return await get_source_data({ db, ...next }) ? next : null
}

async function get_last_chapter({ db, book_name }: { db: D1DatabaseSession, book_name: string }): Promise<string | null> {
	const secondary_ids = await get_secondary_ids({ db, id_primary: book_name })
	if (secondary_ids.length === 0) {
		return null
	}
	return Math.max(...secondary_ids.map(({ id_secondary }) => Number(id_secondary))).toString()
}

async function get_last_verse({ db, book_name, chapter }: { db: D1DatabaseSession, book_name: string, chapter: string }): Promise<string | null> {
	const tertiary_ids = await get_tertiary_ids({ db, id_primary: book_name, id_secondary: chapter })
	if (tertiary_ids.length === 0) {
		return null
	}
	return Math.max(...tertiary_ids.map(({ id_tertiary }) => Number(id_tertiary))).toString()
}
