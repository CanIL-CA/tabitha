import type { HowToChange, HowToChangeData, HowToFields, HowToHint } from '#lib/types.js'
import type { ConceptKey } from '@tabitha/types'

// Which term an entry is for. It can't change once the entry exists: a different term is a new entry.
export const HOW_TO_KEY_FIELDS = ['stem', 'sense', 'part_of_speech'] as const satisfies (keyof HowToFields)[]

// What an edit to an existing entry can change
export const HOW_TO_EDITABLE_FIELDS = ['structure', 'pairing', 'explication', 'notes'] as const satisfies (keyof HowToFields)[]

export const HOW_TO_FIELDS: (keyof HowToFields)[] = [...HOW_TO_KEY_FIELDS, ...HOW_TO_EDITABLE_FIELDS]

// The headings the how-to document uses
export const HOW_TO_FIELD_LABELS: Record<keyof HowToFields, string> = {
	stem: 'Complex term',
	sense: 'Sense',
	part_of_speech: 'Part of speech',
	structure: 'Structure (word combination)',
	pairing: 'Suggested pairings',
	explication: 'Explication',
	notes: 'Notes',
}

// An unused term isn't a complex term, and only a complex term in the Ontology has an explication
const UNUSED_TERM_FIELD_LABELS: Record<keyof HowToFields, string> = {
	...HOW_TO_FIELD_LABELS,
	stem: 'Unused term',
	explication: 'Suggestion',
}

// An unused term is one that isn't in the Ontology, so it has no sense
export function is_unused_term({ sense }: Pick<ConceptKey, 'sense'>): boolean {
	return !sense
}

export function how_to_field_labels(term: Pick<ConceptKey, 'sense'>): Record<keyof HowToFields, string> {
	return is_unused_term(term) ? UNUSED_TERM_FIELD_LABELS : HOW_TO_FIELD_LABELS
}

export function hint_fields(hint: HowToHint): HowToFields {
	const { stem, sense, part_of_speech, structure, pairing, explication, notes } = hint
	return { stem, sense, part_of_speech, structure, pairing, explication, notes: notes ?? '' }
}

export const EMPTY_HOW_TO_FIELDS: HowToFields = {
	stem: '',
	sense: '',
	part_of_speech: 'Noun',
	structure: '',
	pairing: '',
	explication: '',
	notes: '',
}

export function same_how_to_term({ a, b }: { a: HowToFields, b: HowToFields }): boolean {
	return HOW_TO_KEY_FIELDS.every(field => a[field] === b[field])
}

// Only the editable fields that changed, each with its old and new value
export function diff_how_to_fields({ submitted, current }: { submitted: HowToFields, current: HowToFields }): HowToChangeData {
	return Object.fromEntries(
		HOW_TO_EDITABLE_FIELDS.flatMap(field => submitted[field] === current[field] ? [] : [[field, { old: current[field], value: submitted[field] }]]),
	)
}

// Every field of a new entry, with no old value
export function create_how_to_data(fields: HowToFields): HowToChangeData {
	return Object.fromEntries(HOW_TO_FIELDS.map(field => [field, { value: fields[field] }]))
}

// Every field of the entry being deleted, so the change still shows what was removed
export function delete_how_to_data(fields: HowToFields): HowToChangeData {
	return Object.fromEntries(HOW_TO_FIELDS.map(field => [field, { old: fields[field], value: fields[field] }]))
}

// The entry once the change's new values are applied to it
export function apply_how_to_data({ current, data }: { current: HowToFields, data: HowToChangeData }): HowToFields {
	const new_values = Object.fromEntries(Object.entries(data).map(([field, { value }]) => [field, value]))
	return { ...current, ...new_values }
}

// Whoever can approve a suggestion can also reject it instead
export function can_approve_how_to_change({ change, can_update }: { change: HowToChange, can_update: boolean }): boolean {
	return is_open_how_to_suggestion(change) && can_update
}

// A suggestion nobody has approved or rejected yet
export function is_open_how_to_suggestion(change: HowToChange): boolean {
	return !!change.suggested_by && !change.approved_by && !change.rejected_by
}

// e.g. "disciple-A (Noun)", or "fellowship (Noun)" for an unused term
export function format_how_to_term({ stem, sense, part_of_speech }: ConceptKey): string {
	return `${stem}${sense ? `-${sense}` : ''} (${part_of_speech})`
}
