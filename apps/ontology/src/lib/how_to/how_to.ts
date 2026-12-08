import type { HowToChange, HowToChangeData, HowToFields, HowToHint } from '#lib/types.js'
import type { OntologyStatus } from '@tabitha/types'

export const HOW_TO_FIELDS: (keyof HowToFields)[] = ['stem', 'sense', 'part_of_speech', 'structure', 'pairing', 'explication', 'ontology_status', 'level', 'notes']

export const HOW_TO_FIELD_LABELS: Record<keyof HowToFields, string> = {
	stem: 'Stem',
	sense: 'Sense',
	part_of_speech: 'Part of speech',
	structure: 'Structure',
	pairing: 'Pairing',
	explication: 'Explication',
	ontology_status: 'Ontology status',
	level: 'Level',
	notes: 'Notes',
}

// The statuses the how-to sheet used, in the order the form offers them
export const HOW_TO_STATUSES: OntologyStatus[] = ['in ontology', 'approved', 'suggested', 'not used']

// Level -1 means the entry has no level
export const NO_LEVEL = -1

export function hint_fields(hint: HowToHint): HowToFields {
	const { stem, sense, part_of_speech, structure, pairing, explication, ontology_status, level, notes } = hint
	return { stem, sense, part_of_speech, structure, pairing, explication, ontology_status, level, notes: notes ?? '' }
}

export const EMPTY_HOW_TO_FIELDS: HowToFields = {
	stem: '',
	sense: '',
	part_of_speech: 'Noun',
	structure: '',
	pairing: '',
	explication: '',
	ontology_status: 'not used',
	level: NO_LEVEL,
	notes: '',
}

// Only the fields that changed, each with its old and new value
export function diff_how_to_fields({ submitted, current }: { submitted: HowToFields, current: HowToFields }): HowToChangeData {
	return Object.fromEntries(
		HOW_TO_FIELDS.flatMap(field => submitted[field] === current[field] ? [] : [[field, { old: current[field], value: submitted[field] }]]),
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

export function can_approve_how_to_change({ change, can_update }: { change: HowToChange, can_update: boolean }): boolean {
	return !!change.suggested_by && !change.approved_by && can_update
}

export function format_how_to_level(level: number): string {
	return level === NO_LEVEL ? 'N/A' : level.toString()
}
