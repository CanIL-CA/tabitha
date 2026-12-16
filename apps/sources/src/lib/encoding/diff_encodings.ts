import { diffArrays, diffChars } from 'diff'

export type DiffKind = 'same' | 'added' | 'removed'

export type TextPart = {
	text: string
	is_changed: boolean
}

export type DiffSegment = {
	kind: DiffKind
	tokens: string[]
	/** As shown by `simplify_semantic_token`: which characters of each token differ from its replacement. Only set for close replacements. */
	token_parts?: TextPart[][]
}

type ParsedSemanticToken = {
	value: string
	feature_codes: string
}

type DiffTokensOptions = {
	before: string
	after: string
}

const ENTITY_TAGS_AND_VALUE = /~\\wd ~\\tg ([^~]*)~\\lu ([^~]*)/
const TRAILING_PADDING_DOTS = /\.+$/

// One token per encoded word (`~\wd ~\tg ...~\lu value`), so a changed feature code shows as one changed word.
// The noun list (`~|...`) is a token of its own, rather than part of the last word.
const split_semantic_encoding = (encoding: string): string[] => encoding.split(/(?=~\\wd |~\|)/).filter(Boolean)

// Whitespace is kept as its own token so the text can be shown exactly as written.
const split_phase_1_encoding = (encoding: string): string[] => encoding.split(/(\s+)/).filter(Boolean)

const diff_tokens = ({ before, after }: { before: string[], after: string[] }): DiffSegment[] =>
	diffArrays(before, after).map(({ value, added, removed }) => ({
		kind: added ? 'added' : removed ? 'removed' : 'same',
		tokens: value,
	}))

export function diff_semantic_encoding({ before, after }: DiffTokensOptions): DiffSegment[] {
	const segments = diff_tokens({ before: split_semantic_encoding(before), after: split_semantic_encoding(after) })
	return emphasize_replacements(segments)
}

export function diff_phase_1_encoding({ before, after }: DiffTokensOptions): DiffSegment[] {
	return diff_tokens({ before: split_phase_1_encoding(before), after: split_phase_1_encoding(after) })
}

/** For showing the segments of an encoding that has nothing to be compared with. */
export function unchanged_semantic_segments(encoding: string): DiffSegment[] {
	return [{ kind: 'same', tokens: split_semantic_encoding(encoding) }]
}

function parse_semantic_token(token: string): ParsedSemanticToken | null {
	const match = ENTITY_TAGS_AND_VALUE.exec(token)
	if (!match) return null

	return {
		value: match[2].trim(),
		feature_codes: match[1].trim().replace(TRAILING_PADDING_DOTS, ''),
	}
}

// `~\wd ~\tg N-1A1SDAnS3NN........~\lu earth` is shown as `earth N-1A1SDAnS3NN`, and `~\wd ~\tg ~\lu )` as `)`.
// Anything else, such as the noun list, is shown as it is.
export function simplify_semantic_token(token: string): string {
	const parsed = parse_semantic_token(token)
	if (!parsed) return token.trim()

	const { value, feature_codes } = parsed
	return feature_codes ? `${value} ${feature_codes}` : value
}

// Only one thing about the entity changed: its concept (value) or its feature codes, not both.
function is_single_field_edit({ before, after }: { before: string, after: string }): boolean {
	const parsed_before = parse_semantic_token(before)
	const parsed_after = parse_semantic_token(after)
	if (!parsed_before || !parsed_after) return false

	return parsed_before.value === parsed_after.value || parsed_before.feature_codes === parsed_after.feature_codes
}

type Side = 'removed' | 'added'

type Replacement = {
	own: string[]
	other: string[]
	side: Side
}

const IS_ON_OTHER_SIDE: Record<Side, (part: { added?: boolean, removed?: boolean }) => boolean | undefined> = {
	removed: part => part.added,
	added: part => part.removed,
}

const is_noun_list = (token: string): boolean => token.startsWith('~|')

const unchanged_parts = (token: string): TextPart[] => [{ text: simplify_semantic_token(token), is_changed: false }]

function mark_changed_characters({ own, other, side }: { own: string, other: string, side: Side }): TextPart[] {
	const [before, after] = side === 'removed' ? [own, other] : [other, own]

	return diffChars(simplify_semantic_token(before), simplify_semantic_token(after))
		.filter(part => !IS_ON_OTHER_SIDE[side](part))
		.map(part => ({ text: part.value, is_changed: Boolean(part.added || part.removed) }))
}

function find_replacement({ segments, index }: { segments: DiffSegment[], index: number }): Replacement | null {
	const segment = segments[index]
	const next = segments[index + 1]
	const previous = segments[index - 1]

	if (segment.kind === 'removed' && next?.kind === 'added') return { own: segment.tokens, other: next.tokens, side: 'removed' }
	if (segment.kind === 'added' && previous?.kind === 'removed') return { own: segment.tokens, other: previous.tokens, side: 'added' }
	return null
}

// Every entity was replaced by a close relative of itself: same number of them, each changed in one way only.
function are_entities_close_replacements({ own_entities, other_entities }: { own_entities: string[], other_entities: string[] }): boolean {
	if (own_entities.length === 0 || own_entities.length !== other_entities.length) return false

	return own_entities.every((token, index) => is_single_field_edit({ before: token, after: other_entities[index] }))
}

// Close replacements of a few entities are worth a closer look, and so is any change to the noun list;
// anything bigger (inserted, deleted or wholly different entities) is already clear from the whole-token highlight.
function mark_replacement({ own, other, side }: Replacement): TextPart[][] | undefined {
	const own_entities = own.filter(token => !is_noun_list(token))
	const other_entities = other.filter(token => !is_noun_list(token))
	const other_noun_list = other.find(is_noun_list)
	const are_entities_close = are_entities_close_replacements({ own_entities, other_entities })

	if (!are_entities_close && (other_noun_list === undefined || !own.some(is_noun_list))) return undefined

	return own.map((token, index) => {
		if (is_noun_list(token)) return other_noun_list === undefined ? unchanged_parts(token) : mark_changed_characters({ own: token, other: other_noun_list, side })
		if (!are_entities_close) return unchanged_parts(token)

		return mark_changed_characters({ own: token, other: other_entities[own.slice(0, index).filter(earlier => !is_noun_list(earlier)).length], side })
	})
}

function emphasize_replacements(segments: DiffSegment[]): DiffSegment[] {
	return segments.map((segment, index) => {
		const replacement = find_replacement({ segments, index })
		const token_parts = replacement && mark_replacement(replacement)
		return token_parts ? { ...segment, token_parts } : segment
	})
}
