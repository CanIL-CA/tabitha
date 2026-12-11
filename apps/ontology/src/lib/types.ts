import type { OntologyStatus, ConceptKey, HowToEntry, Reference, PartOfSpeech, SourceEntity } from '@tabitha/types'

export type DbRowExample = {
	ref_type: string
	ref_id_primary: number
	ref_id_secondary: number
	ref_id_tertiary: number
	context_json: string
}

export type DbRowConcept = ConceptKey & {
	id: string
	level: number
	categorization: string
	examples: string
	curated_examples: string
	gloss: string
	brief_gloss: string
	occurrences: number
}

// the Ontology-specific and more detailed version of OntologyResult from the search API
export type Concept = Omit<DbRowConcept, 'level' | 'curated_examples' | 'part_of_speech'> & {
	part_of_speech: PartOfSpeech | 'Function Word'
	level: string
	categories: string[]
	curated_examples: CuratedExample[]
	curated_examples_raw: string
	status: OntologyStatus
	how_to_hints: HowToHint[]
	pending_changes: OntologyChange[]
}

// A how-to entry as the Complex_Terms table holds it, with the id that edits refer to
export type HowToHint = ConceptKey & HowToEntry & {
	id: number
	notes: string | null
}

//===============
// How-to entry change types

// The fields of a how-to entry that an edit can change
export type HowToFields = {
	stem: string
	sense: string
	part_of_speech: PartOfSpeech
	structure: string
	pairing: string
	explication: string
	notes: string
}

export type HowToChangeAction = 'create' | 'update' | 'delete'

export type HowToChangeData = {
	[Field in keyof HowToFields]?: FieldChangeData<HowToFields[Field]>
}

// Which entry a change is for, as it was when the change was recorded: an entry's term alone doesn't identify it
export type HowToChangeEntry = ConceptKey & {
	structure: string
}

export type HowToChange = {
	id: number
	how_to_id: number | null
	entry: HowToChangeEntry
	action: HowToChangeAction
	data: HowToChangeData
	// the suggester's note to whoever reviews the suggestion
	comment?: string
	suggested_by: WorkflowInfo | null
	approved_by: WorkflowInfo | null
	rejected_by: WorkflowInfo | null
	// the reviewer's reason for rejecting the suggestion, for the suggester
	rejection_reason?: string
	// whether the viewing user may approve or reject this change, computed server-side from their permissions
	can_approve?: boolean
}

// What the create and update pages submit. A comment is kept only when the save is a suggestion.
export type HowToSubmission = HowToFields & {
	id?: number
	comment?: string
}

//===============
// Examples

export type CuratedExample = {
	reference: Reference
	encoding: CuratedExampleEncoding
	sentence: string
}

/**
 * An entity of a curated example is a source entity with only what an example uses, so that it can be used the same way:
 * - category: for a phrase or clause, the category of the source entity. For a word, its part of speech, or '' when it was read from an encoded line, which does not say.
 * - category_abbr: what a phrase or clause shows as
 * - value: the bracket of a phrase or clause (or ')' or ']' for the end of one), or the stem of a word
 * - feature_codes: the code that follows the start token of a phrase or clause, which is not the positional codes of a source entity
 * - features: those of use to the example, including ones that have no code in the format, which are known only for an example made from a verse
 */
export type CuratedExampleEntity = Pick<SourceEntity, 'category' | 'category_abbr' | 'value' | 'feature_codes' | 'features'>
export type CuratedExampleEntityStructured = CuratedExampleEntity & { parent: number }

export type CuratedExampleEncoding = CuratedExampleEntity[]

export type EncodedCuratedExample =
	| { encoded_example: string }
	| { error: string }

export type ContextArgumentMap = Map<string, string[]>
export type Option = string
export type Options = Set<Option>
export type FilterMap = Map<string, Options>
export type FilterRulesMap = Map<string, FilterMap>

//===============
// Ontology Change types

export type ConceptUpdateData = ConceptKey & {
	level: string
	gloss: string
	brief_gloss: string
	categories: string[]
	curated_examples: string
}

export type ConceptCreateData = ConceptUpdateData

export type OntologyChangeAction = 'create' | 'update' // TODO: | 'delete'

export type FieldChangeData<T> = {
	old?: T
	value: T
}

export type OntologyChangeDataFields = {
	level?: FieldChangeData<string>
	gloss?: FieldChangeData<string>
	brief_gloss?: FieldChangeData<string>
	categories?: FieldChangeData<string[]>
	curated_examples?: FieldChangeData<string>
}

// The domain-layer view of a requested change: a field-level old/value diff plus approval/application
// bookkeeping. This is distinct from a QueuedMutation (apps/ontology/src/lib/offline/queue.ts), the
// transport-layer view: a not-yet-delivered write request carrying the full new record plus delivery
// bookkeeping (status, retry_count). Producing one from the other requires diffing the mutation's body
// against a concept's current data (see apps/ontology/src/lib/offline/pending.ts).
export type OntologyChange = {
	id: number
	concept: ConceptKey
	data: OntologyChangeDataFields
	action: OntologyChangeAction
	// the suggester's note to whoever reviews the suggestion
	comment?: string
	suggested_by: WorkflowInfo | null
	approved_by: WorkflowInfo | null
	rejected_by: WorkflowInfo | null
	// the reviewer's reason for rejecting the suggestion, for the suggester
	rejection_reason?: string
	applied_date: Date | null
	version: string | null
	// set for changes synthesized client-side from the offline queue -- not yet sent to the server at all,
	// as opposed to a change the server recorded but hasn't applied/approved yet
	is_unsynced?: boolean
	// whether the viewing user is allowed to approve or reject this specific change -- computed server-side (see
	// can_approve_change in changes.ts) since it depends on the viewer's permissions, not just the change itself
	can_approve?: boolean
	// whether the viewing user may edit this suggestion -- computed server-side (see can_edit_change in changes.ts)
	can_edit?: boolean
}

export type WorkflowInfo = {
	id?: number
	name: string
	date: Date
}

export type ApplyPendingResult = {
	count: number
	failed: number
	version: string
	changes: OntologyChange[]
	timestamp: Date
}

export type SaveResult = 'applied' | 'pending' | 'queued'

//===============
// for the create/update Concept pages

// What the create/update pages submit: change_id is set when the save edits an existing, still-unapproved
// suggestion in place instead of recording a new change. A comment is kept only when the save is a suggestion.
// The how-to fields an approver can fill in on the create concept page; the term comes from the new concept
export type ConceptHowToEntry = Pick<HowToFields, 'structure' | 'pairing' | 'explication' | 'notes'>

export type ConceptSubmission = ConceptUpdateData & {
	change_id?: number
	comment?: string
	how_to?: ConceptHowToEntry
}

export type SenseStatus = 'in ontology' | 'suggested' | 'approved' | 'unsynced'

// one sense of a stem and part of speech, either already in the Ontology or still waiting to be added
// the stem and part of speech are already known
export type StemSense = {
	sense: string
	gloss: string
	status: SenseStatus
	change_id?: number
}

export type StemSensesResult = {
	stem: string
	senses: StemSense[]
	next_sense: string
	has_pending_create: boolean
}

export type ValidationResult = {
	errors: Partial<Record<keyof ConceptUpdateData, string[]>>
	warnings: Partial<Record<keyof ConceptUpdateData, string[]>>
}
