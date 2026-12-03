import type { PartOfSpeech } from './core'
import type { Reference } from './reference'
import type { FeatureName, FeatureValue, SourceFeature } from './source'

//===============
// base text API

export type TargetTextResult = {
	reference: Reference
	texts: TargetTextData[]
}

export type TargetTextData = {
	text: string
	audience: string
	ideal?: string
}

//===============
// lookup/features API

export type TargetFeature = SourceFeature

export type TargetFeatureResult = {
	source: TargetFeature[]
	lexical: TargetFeature[]
}

//===============
// lookup/forms API

export type TargetFormResult = {
	id: number
	stem: string
	part_of_speech: PartOfSpeech
	form: string
	features?: Record<FeatureName, FeatureValue>
}
