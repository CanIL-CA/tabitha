import type { PrimaryIdReference } from '@tabitha/types'

/**
 * Canonical registry of source texts, each backed by its own D1 database (one `DB_Sources_<text>`
 * binding per entry -- see apps/sources/wrangler.jsonc and
 * docs/decisions/0028-per-text-sources-databases.md). Each name is also the text's `type` in a
 * Reference and the prefix of its raw TBTA export (`raw/<text>_<date>.tbta.sqlite`). Add a new
 * source text here first, then add its binding.
 */
export const SOURCE_TEXTS = ['Bible', 'GrammarIntroduction', 'CommunityDevelopmentTexts'] as const

export type SourceText = typeof SOURCE_TEXTS[number]

/** The registry's spelling of `type`, matched case-insensitively, or undefined for an unknown text. */
export function find_source_text(type: string): SourceText | undefined {
	const lowered = type.toLowerCase()
	return SOURCE_TEXTS.find(text => text.toLowerCase() === lowered)
}

export const DEFAULT_SOURCE_TEXT: SourceText = 'Bible'

/**
 * The only source text with verse status: it comes from the encoding team's Kanboard board, which
 * tracks just the Bible. Every other text's ChapterStatus table is empty, so its status says nothing
 * about review.
 */
export const STATUS_SOURCE_TEXT: SourceText = 'Bible'

/**
 * Map lookup for the source and book of a reference.
 * 
 * ReferenceUtils.cpp CReferenceUtils::GetSourceTextName
 */
export const SOURCE_TEXTS_BY_INDEX: Record<number, SourceText> = {
	// 3: 'MissionsDocuments',
	4: 'Bible',
	6: 'GrammarIntroduction',
	7: 'CommunityDevelopmentTexts',
}

export const SOURCE_TEXTS_BY_NAME = Object.fromEntries(Object.entries(SOURCE_TEXTS_BY_INDEX).map(([i, type]) => [type, Number(i)])) as Record<SourceText, number>

export const SOURCE_TEXT_NAMES: Record<SourceText, string> = {
	'Bible': 'Bible',
	'GrammarIntroduction': 'Grammar Introduction',
	'CommunityDevelopmentTexts': 'Community Development Texts',
}

export function source_text_index(type: string): number {
	const text = find_source_text(type)
	return text ? SOURCE_TEXTS_BY_NAME[text as SourceText] : -1
}

export function source_text_name(index: number): string | undefined {
	return SOURCE_TEXTS_BY_INDEX[index]
}

type SourcePrimaryIds = Record<number, string>

/**
 * The 66 books of the Bible, in canonical order, keyed by book number.
 *
 * Because all keys are integer-like, `Object.keys`/`Object.values` always iterate them in
 * ascending numeric order regardless of literal insertion order (per the ECMAScript spec for
 * integer-index property keys) -- so consumers can rely on `Object.values(BIBLE_BOOKS)` for a
 * book-ordered array without needing to sort it.
 */
export const BIBLE_BOOKS: SourcePrimaryIds = {
	1: 'Genesis',
	2: 'Exodus',
	3: 'Leviticus',
	4: 'Numbers',
	5: 'Deuteronomy',
	6: 'Joshua',
	7: 'Judges',
	8: 'Ruth',
	9: '1 Samuel',
	10: '2 Samuel',
	11: '1 Kings',
	12: '2 Kings',
	13: '1 Chronicles',
	14: '2 Chronicles',
	15: 'Ezra',
	16: 'Nehemiah',
	17: 'Esther',
	18: 'Job',
	19: 'Psalms',
	20: 'Proverbs',
	21: 'Ecclesiastes',
	22: 'Song of Solomon',
	23: 'Isaiah',
	24: 'Jeremiah',
	25: 'Lamentations',
	26: 'Ezekiel',
	27: 'Daniel',
	28: 'Hosea',
	29: 'Joel',
	30: 'Amos',
	31: 'Obadiah',
	32: 'Jonah',
	33: 'Micah',
	34: 'Nahum',
	35: 'Habakkuk',
	36: 'Zephaniah',
	37: 'Haggai',
	38: 'Zechariah',
	39: 'Malachi',
	40: 'Matthew',
	41: 'Mark',
	42: 'Luke',
	43: 'John',
	44: 'Acts',
	45: 'Romans',
	46: '1 Corinthians',
	47: '2 Corinthians',
	48: 'Galatians',
	49: 'Ephesians',
	50: 'Philippians',
	51: 'Colossians',
	52: '1 Thessalonians',
	53: '2 Thessalonians',
	54: '1 Timothy',
	55: '2 Timothy',
	56: 'Titus',
	57: 'Philemon',
	58: 'Hebrews',
	59: 'James',
	60: '1 Peter',
	61: '2 Peter',
	62: '1 John',
	63: '2 John',
	64: '3 John',
	65: 'Jude',
	66: 'Revelation',
}

/**
 * ReferenceUtils.cpp CReferenceUtils::GetBookNumber
 */
const GRAMMAR_INTRODUCTION_PRIMARY_IDS: SourcePrimaryIds = {
	1: 'Nouns',
	2: 'Verbs',
	3: 'Adjectives',
	4: 'Adverbs',
	5: 'Adpositions',
	6: 'Pronouns',
	7: 'Noun Phrases',
	8: 'Clauses',
	9: 'Discourse',
	10: 'Theta Grids',
}

/**
 * ReferenceUtils.cpp CReferenceUtils::GetBookNumber
 */
const COMMUNITY_DEVELOPMENT_PRIMARY_IDS: SourcePrimaryIds = {
	1: 'Infected Eye',
	2: "Kande's Story",
	3: 'Avian Influenza',
}

/**
 * Map lookup for the source and book of a reference.
 *
 * As of Nov 2023, the Ontology data looked like this:
 * | source | count 	|
 * |--------|--------|
 * |	3		|	6		| "Missions Documents"
 * |	4		|	1087	| "Bible"
 * |	6		|	57		| "Grammar Introduction"
 * |	7		|	75		| "Community Development Texts"
 *
 * ReferenceUtils.cpp CReferenceUtils::GetSourceTextName
 */
export const SOURCE_PRIMARY_IDS_BY_INDEX: Record<SourceText, SourcePrimaryIds> = {
	'Bible': BIBLE_BOOKS,
	'GrammarIntroduction': GRAMMAR_INTRODUCTION_PRIMARY_IDS,
	'CommunityDevelopmentTexts': COMMUNITY_DEVELOPMENT_PRIMARY_IDS,
}

export const SOURCE_PRIMARY_IDS_BY_NAME: Record<SourceText, Record<string, number>> = {
	'Bible': reverse_primary_id_map(BIBLE_BOOKS),
	'GrammarIntroduction': reverse_primary_id_map(GRAMMAR_INTRODUCTION_PRIMARY_IDS),
	'CommunityDevelopmentTexts': reverse_primary_id_map(COMMUNITY_DEVELOPMENT_PRIMARY_IDS),
}

function reverse_primary_id_map(record: SourcePrimaryIds): Record<string, number> {
	return Object.fromEntries(Object.entries(record).map(([k, v]) => [v, Number(k)]))
}

/** A source text's primary ids in canonical order; integer keys make `Object.values` iterate in ascending order. */
export function list_primary_ids(type: SourceText): string[] {
	return Object.values(SOURCE_PRIMARY_IDS_BY_INDEX[type] ?? {})
}

/**
 * A reference's position in the canonical order, or -1 for a primary_id that doesn't exist, so
 * `(a, b) => primary_id_index(a) - primary_id_index(b)` sorts by order rather than the
 * natural alphabetical order.
 */
export function primary_id_index({ type, id_primary }: PrimaryIdReference): number {
	return SOURCE_PRIMARY_IDS_BY_NAME[type as SourceText]?.[id_primary] ?? -1
}

export function primary_id_name({ type, index }: { type: string, index: number }): string | undefined {
	return SOURCE_PRIMARY_IDS_BY_INDEX[type as SourceText]?.[index]
}

/** Named inclusive ranges of a type's `primary_id_orders` positions, for the types that group their primary ids. */
export const PRIMARY_ID_GROUPINGS: Partial<Record<SourceText, Record<string, [number, number]>>> = {
	'Bible': {
		'Old Testament': [1, 39],
		'New Testament': [40, 66],
	},
}

export function get_grouping(primary_id_ref: PrimaryIdReference): string | undefined {
	const groupings = PRIMARY_ID_GROUPINGS[primary_id_ref.type as SourceText]
	if (!groupings) return undefined

	return get_grouping_internal({ primary_id_ref, groupings })
}

function get_grouping_internal({ primary_id_ref, groupings }: { primary_id_ref: PrimaryIdReference, groupings: Record<string, [number, number]> }) {
	const index = primary_id_index(primary_id_ref)
	if (index === -1) return undefined

	return Object.entries(groupings).find(([, range]) => index >= range[0] && index <= range[1])?.[0]
}

/**
 * Splits primary ids into their source text's named groups, in the order the groups are defined,
 * followed by a `null` group for ids outside every group (all of them, for a source text without
 * groups). Ids keep their given order within a group, and empty groups are left out.
 */
export function group_primary_ids({ type, ids }: { type: string, ids: string[] }): Map<string | null, string[]> {
	const groupings = PRIMARY_ID_GROUPINGS[type as SourceText]
	if (!groupings) return new Map([[null, ids]])

	const ids_by_group = Map.groupBy(ids, id_primary => get_grouping_internal({ primary_id_ref: { type, id_primary }, groupings }) ?? null)
	const group_order = [...Object.keys(PRIMARY_ID_GROUPINGS[type as SourceText] ?? {}), null]

	return new Map(group_order.flatMap(group => {
		const grouped_ids = ids_by_group.get(group)
		return grouped_ids ? [[group, grouped_ids] as const] : []
	}))
}
