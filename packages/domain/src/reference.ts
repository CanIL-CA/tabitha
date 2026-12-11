import type { Reference } from '@tabitha/types'
import { list_primary_ids, primary_id_index, SOURCE_PRIMARY_IDS_BY_NAME, SOURCE_TEXTS_BY_NAME, type SourceText } from './source'

// Words of letters (plus _ and '), single spaces between them, an optional leading book number,
// then an optional " chapter[:verse]". No two parts can match the same characters, which keeps
// matching linear on search-box input (overlapping parts made it quadratic, a ReDoS risk).
const WORD = String.raw`[A-Za-z][A-Za-z_']*`
const NAME = String.raw`(?:\d )?${WORD}(?: ${WORD})*`
const REFERENCE_REGEX = new RegExp(String.raw`^(?<id_primary>${NAME})(?: (?<id_secondary>\d+)(?::(?<id_tertiary>\d+))?)?$`)

function match_reference(input: string): { id_primary?: string, id_secondary?: string, id_tertiary?: string } {
	return input.trim().replace(/\s+/g, ' ').match(REFERENCE_REGEX)?.groups ?? {}
}

// Canonical spelling only, so `String(number)` gives back the URL: `010` or `1e1` doesn't match.
const REFERENCE_NUMBER = /^(?:0|[1-9][0-9]*)$/

/** A chapter or verse number as written in a URL, or undefined unless it is spelled canonically. */
export function parse_reference_number(param: string): number | undefined {
	return REFERENCE_NUMBER.test(param) ? Number(param) : undefined
}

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
	const { id_primary, id_secondary, id_tertiary } = match_reference(input)
	if (!id_primary) return undefined

	const primary_lower = id_primary.toLowerCase()
	const type = TYPES_BY_PRIMARY_ID.get(primary_lower)
	if (!type) return undefined

	const id_primary_match = list_primary_ids(type).find(id => id.toLowerCase() === primary_lower)
	if (!id_primary_match) return undefined

	const ref: Reference = {
		type,
		id_primary: id_primary_match,
		id_secondary: id_secondary ? Number(id_secondary) : 1,
		id_tertiary: id_tertiary ? Number(id_tertiary) : 1,
	}

	return ref
}

/**
 * Whether search-box input should open a verse rather than search Phase 1 text: it names a Bible
 * book, or at least ends in a chapter number (so a near-miss like "Psalm 23" still goes to the
 * reference it was meant as rather than turning into a text search).
 */
export function is_reference_query(input: string): boolean {
	const { id_primary, id_secondary } = match_reference(input)
	if (!id_primary) return false

	return TYPES_BY_PRIMARY_ID.has(id_primary.toLowerCase()) || id_secondary !== undefined
}

// eslint-disable-next-line tabitha/one-parameter -- a sort comparator, passed straight to .toSorted()
export function compare_references(a: Reference, b: Reference) {
	return (SOURCE_TEXTS_BY_NAME[a.type as SourceText] ?? 0) - (SOURCE_TEXTS_BY_NAME[b.type as SourceText] ?? 0)
		|| primary_id_index(a) - primary_id_index(b)
		|| a.id_secondary - b.id_secondary
		|| a.id_tertiary - b.id_tertiary
}

// eslint-disable-next-line tabitha/one-parameter -- a sort comparator, passed straight to .toSorted()
export function compare_by_reference(a: { reference: Reference }, b: { reference: Reference }) {
	return compare_references(a.reference, b.reference)
}