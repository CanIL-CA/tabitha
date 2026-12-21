type Side = 'common' | 'literal' | 'dynamic'

type Segment = {
	side: Side
	text: string
	closed: boolean	// Whether the text marks where this alternative ends.
}

type RenderingMarkers = {
	segment: (text: string) => Segment[]
	meaning_alternate?: RegExp
}

export type Renderings = {
	literal: string
	dynamic: string
}

// TBTA writes a Literal/Dynamic rendering choice inline, and each LWC labels it its own way.
const MARKERS_BY_LWC: Record<string, RenderingMarkers> = {
	'English': {
		segment: segment_labelled({ literal: '(Literal)', dynamic: '(Dynamic)', end: '(End of Alternates)' }),
		meaning_alternate: /\((?:Primary|Alternate \d+)\)|Alternate \d+:/,
	},
	'Indonesian': {
		segment: segment_labelled({ literal: '(Terjemahan Harafiah)', dynamic: '(Terjemahan Dinamis)', end: '(Akhir Alternatif)' }),
		meaning_alternate: /\((?:Utama|Alternatif \d+)\)/,
	},
	'Swahili': {
		segment: segment_wrapped,
		meaning_alternate: /<(?:Primary|Alternate \d+):/,
	},
	'Tagalog': {
		segment: segment_labelled({ literal: '<Literal na kahalili:>', dynamic: '<Dinamikong alternatibo:>', end: '<Katapusan ng mga kahalili>' }),
	},
}

// Returns undefined when the verse has no rendering choice, or when it can't be split without guessing.
export function split_rendering_alternates({ text, lwc }: { text: string, lwc: string }): Renderings | undefined {
	const markers = MARKERS_BY_LWC[lwc]
	// Meaning alternates reuse the end label, so a verse holding both can't be split reliably.
	if (!markers || markers.meaning_alternate?.test(text)) return

	const segments = markers.segment(text).filter(segment => segment.side !== 'common' || segment.text.trim())
	const groups = group_alternatives(segments)
	if (!groups.length || !groups.every(is_splittable)) return

	return {
		literal: join_side({ segments, side: 'literal' }),
		dynamic: join_side({ segments, side: 'dynamic' }),
	}
}

function segment_labelled({ literal, dynamic, end }: { literal: string, dynamic: string, end: string }): (text: string) => Segment[] {
	const side_by_label: Record<string, Side> = { [literal]: 'literal', [dynamic]: 'dynamic', [end]: 'common' }
	const label_pattern = new RegExp(`(${[literal, dynamic, end].map(escape_regexp).join('|')})`)

	return text => {
		const [opening, ...labelled] = text.split(label_pattern)
		const segments: Segment[] = [{ side: 'common', text: opening, closed: true }]
		for (let i = 0; i < labelled.length; i += 2) {
			const side = side_by_label[labelled[i]]
			const next_label = labelled[i + 2]
			// A Dynamic alternative runs to the next label. Unless that label is another Dynamic one or the end label, the text doesn't say whether it ends there.
			const closed = side !== 'dynamic' || next_label === dynamic || next_label === end
			segments.push({ side, text: labelled[i + 1], closed })
		}
		return segments
	}
}

// Swahili wraps each alternative whole, as in "<Literal: …> <Dynamic: …>", so every one is closed.
const WRAPPED_ALTERNATIVE = /<(Literal|Dynamic)(?: Alternate)?:\s*((?:<<[^<>]*>>|[^<>])*)>/
const SIDE_BY_WRAPPER: Record<string, Side> = { Literal: 'literal', Dynamic: 'dynamic' }

function segment_wrapped(text: string): Segment[] {
	const [opening, ...wrapped] = text.split(WRAPPED_ALTERNATIVE)
	const segments: Segment[] = [{ side: 'common', text: opening, closed: true }]
	for (let i = 0; i < wrapped.length; i += 3) {
		segments.push({ side: SIDE_BY_WRAPPER[wrapped[i]], text: wrapped[i + 1], closed: true })
		segments.push({ side: 'common', text: wrapped[i + 2], closed: true })
	}
	return segments
}

// One group is a run of alternatives between common text, starting again wherever a Literal follows a Dynamic.
function group_alternatives(segments: Segment[]): Segment[][] {
	const groups: Segment[][] = []
	let previous: Segment | undefined
	for (const segment of segments) {
		const starts_group = segment.side === 'literal'
			? previous?.side !== 'literal'
			: segment.side === 'dynamic' && (previous === undefined || previous.side === 'common')
		if (starts_group) groups.push([])
		if (segment.side !== 'common') groups.at(-1)!.push(segment)
		previous = segment
	}
	return groups
}

const SENTENCE_END = /[.?!]["”’']?(?:>>)?$/

function is_splittable(group: Segment[]): boolean {
	const sides = group.map(segment => segment.side === 'literal' ? 'L' : 'D').join('')
	if (!/^L+D+$/.test(sides)) return false
	// An open-ended group is safe only when it holds whole sentences, so it can't have run on into the common text.
	return group.at(-1)!.closed || group.every(segment => SENTENCE_END.test(segment.text.trim()))
}

function join_side({ segments, side }: { segments: Segment[], side: Side }): string {
	return segments
		.filter(segment => segment.side === 'common' || segment.side === side)
		.map(segment => segment.text.trim())
		.filter(Boolean)
		.join(' ')
		.replace(/\s+([,.;:?!])/g, '$1')	// Common text can carry on mid-sentence after a group, as in "puso <end label>. At".
}

function escape_regexp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
