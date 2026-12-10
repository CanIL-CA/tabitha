import type { OntologyChangeAction } from '#lib/types.js'
import type { PartOfSpeech } from '@tabitha/types'

export type Permission = 'PROTECTED_ACCESS' | 'ADD_CONCEPT' | 'UPDATE_CONCEPT' | 'DELETE_CONCEPT'

// A change as changes.ts reads it: the who and when come from its Change_Events
export type DbOntologyChange = {
	id: number
	concept_stem: string
	concept_sense: string
	concept_part_of_speech: PartOfSpeech
	data: string
	action: OntologyChangeAction
	comment: string | null
	suggested_by_id: number | null
	suggested_date: string | null
	approved_by_id: number | null
	approved_date: string | null
	rejected_by_id: number | null
	rejected_date: string | null
	rejection_reason: string | null
	applied_date: string | null
	version: string | null
}
