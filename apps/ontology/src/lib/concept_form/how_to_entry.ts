import type { ConceptHowToEntry } from '#lib/types.js'
import type { OntologyPermissions } from '@tabitha/auth'
import { is_complex_level } from '@tabitha/domain/ontology'

type HowToEntryAllowedOptions = {
	readonly permissions: Pick<OntologyPermissions, 'can_add' | 'can_update'> | undefined
	readonly level: number
	readonly is_editing_suggestion: boolean
}

// Only approvers add a how-to entry with a new concept: a suggested concept doesn't exist until it's approved,
// and a how-to entry needs its concept to exist (#343). Only complex concepts have how-to entries.
export function how_to_entry_allowed({ permissions, level, is_editing_suggestion }: HowToEntryAllowedOptions): boolean {
	return !is_editing_suggestion && !!permissions?.can_add && !!permissions.can_update && is_complex_level(level)
}

export const EMPTY_CONCEPT_HOW_TO_ENTRY: ConceptHowToEntry = {
	structure: '',
	pairing: '',
	explication: '',
	notes: '',
}

export function is_empty_how_to_entry(entry: ConceptHowToEntry): boolean {
	return Object.values(entry).every(value => !value.trim())
}
