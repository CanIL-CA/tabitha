import type { SourceEntityCategory, EncodingEntityCategory, FeatureName, FeatureValue, NounList, Reference, SourceEntity, SourceStatus, OntologyResult, AnalysisResult } from '@tabitha/types'
import type { SensesByConcept } from '#lib/data/ontology_senses.js'

//===============
// UI related

export type ViewSettings = {
	show_hover_popups: boolean
	show_boundary_labels: boolean
	show_feature_codes: boolean
	show_brief_gloss: boolean
}

export type GenerateSettings = {
	audiences: number[]
}

export type NavData = {
	previous: Reference | null
	current: Reference
	next: Reference | null
}

export type PageData = {
	source: PageSource
	ontology_senses: SensesByConcept
}

export type PageSource = DbSource & {
	parsed_semantic_encoding: PageSourceEntity[]
	noun_list: NounList
}

export type PageSourceEntity = SourceEntity & {
	id: number
	parent_id: number
	boundary_category: string
}

export type AnalyzedTextResult = Pick<AnalysisResult, 'status' | 'tokens'> & {
	source_entities: PageSourceEntity[]
	ontology_results: OntologyResult[]
}

//===============
// Db types

export type DbSource = Reference & {
	phase_1_encoding: string
	semantic_encoding: string
	status: SourceStatus
	notes: string
}

export type DbFeature = {
	category: SourceEntityCategory
	position: number
	code: string
	feature: FeatureName
	value: FeatureValue
	example?: string
}

//===============
// Feature map

export type FeatureValueInfo = {
	value: FeatureValue
	code: string
	example?: string
}

export type FeatureInfo = {
	name: FeatureName
	values: FeatureValueInfo[]
}

export type FeatureMap = Map<EncodingEntityCategory, FeatureInfo[]>

//===============
// Phase 1 text search

export type MatchSegment = {
	text: string
	is_match: boolean
}

export type Phase1SearchHit = {
	reference: Reference
	status: SourceStatus
	segments: MatchSegment[]
}

export type Phase1SearchResults = {
	terms: string[]
	hits: Phase1SearchHit[]
	total_count: number
}

//===============
// Changes

export type SourceChangeBatch = {
	id: number
	name: string
	comment: string
	base_version: string
	user: ChangesUserInfo
	suggested_date: Date | null
	approved_by: ChangesUserInfo | null
	approved_date: Date | null
	applied_date: Date | null
	version: string | null
	can_approve?: boolean
	can_edit?: boolean
}

export type SourceChange = {
	id: number
	batch: SourceChangeBatch
	reference: Reference
	phase_1_encoding: string
	semantic_encoding: string
	notes: string
	saved_date: Date
}

export type ChangesUserInfo = {
	id?: number
	name: string
}

export type NewSourceChange = Pick<SourceChange, 'reference' | 'phase_1_encoding' | 'semantic_encoding' | 'notes'> & {
	batch_name: string
	batch_comment: string
	user_id: number
}

export type SourceChangeSubmission = Pick<NewSourceChange, 'phase_1_encoding' | 'semantic_encoding' | 'notes' | 'batch_name' | 'batch_comment'>

export type SourceBatchEditableData = Pick<SourceChangeBatch, 'name' | 'comment'>

export type ChangeLogBatch = SourceChangeBatch & {
	references: Reference[]
}

export type ChangeEncodings = Pick<SourceChange, 'phase_1_encoding' | 'semantic_encoding'>

/** `previous` is null when the verse had no earlier Change to compare against. */
export type ChangeDiffEncodings = {
	current: ChangeEncodings
	previous: ChangeEncodings | null
}
