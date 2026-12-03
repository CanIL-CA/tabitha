import type { Reference } from '@tabitha/types'
import { primary_id_index, SOURCE_PRIMARY_IDS_BY_NAME, SOURCE_TEXTS_BY_NAME, type SourceText } from './source'

const REFERENCE_REGEX = /^([\dA-Za-z\s]+?)\s*(\d+)?(?::(\d+))?$/

const TYPES_BY_PRIMARY_ID = new Map<string, SourceText>(
	Object.entries(SOURCE_PRIMARY_IDS_BY_NAME).flatMap(([type, primary_ids]) => Object.keys(primary_ids).map(id => [id.toLowerCase(), type as SourceText])),
)

/**
 * Parses a verse reference string into a Reference object.
 * It will detect and use whatever source text the id_primary belongs to.
 * Examples of accepted formats:
 *   "John 3:16"
 *   "Genesis 1:1"
 *   "Psalms 23" -> Psalms 23:1
 *   "1 Corinthians 13:4"
 *   "Nouns 1:6"
 */
export function parse_reference(input: string): Reference | undefined {
	const match = input.trim().match(REFERENCE_REGEX)

	if (!match) return undefined

	const [, id_primary, id_secondary, id_tertiary] = match

	const type = TYPES_BY_PRIMARY_ID.get(id_primary.trim().toLowerCase())
	if (!type) return undefined

	const ref: Reference = {
		type,
		id_primary: id_primary.trim(),
		id_secondary: id_secondary ? id_secondary : '1',
		id_tertiary: id_tertiary ? id_tertiary : '1',
	}

	return ref
}

/**
 * Whether search-box input should open a verse rather than search Phase 1 text: it names a Bible
 * book, or at least ends in a chapter number (so a near-miss like "Psalm 23" still goes to the
 * reference it was meant as rather than turning into a text search).
 */
export function is_reference_query(input: string): boolean {
	const match = input.trim().match(REFERENCE_REGEX)
	if (!match) return false

	const [, id_primary, id_secondary] = match
	return TYPES_BY_PRIMARY_ID.has(id_primary.trim().toLowerCase()) || id_secondary !== undefined
}

// eslint-disable-next-line tabitha/one-parameter -- a sort comparator, passed straight to .toSorted()
export function compare_references(a: Reference, b: Reference) {
	return (SOURCE_TEXTS_BY_NAME[a.type as SourceText] ?? 0) - (SOURCE_TEXTS_BY_NAME[b.type as SourceText] ?? 0)
		|| primary_id_index(a) - primary_id_index(b)
		|| Number(a.id_secondary) - Number(b.id_secondary)
		|| Number(a.id_tertiary) - Number(b.id_tertiary)
}

// eslint-disable-next-line tabitha/one-parameter -- a sort comparator, passed straight to .toSorted()
export function compare_by_reference(a: { reference: Reference }, b: { reference: Reference }) {
	return compare_references(a.reference, b.reference)
}