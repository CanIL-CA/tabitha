import { primary_id_index, source_text_index } from '@tabitha/domain'
import type { Reference } from '@tabitha/types'

// Everything the engine needs to generate one verse, apart from the audience.
export type GenerationJob = {
	source: number
	book: number
	chapter: number
	verse: number
	encoding: string
	previous_encoding: string
}

export type VerseGeneration = { job: GenerationJob } | { error: string }

export function verse_generation({ reference, encoding, previous_encoding }: { reference: Reference, encoding: string, previous_encoding?: string }): VerseGeneration {
	const type_number = source_text_index(reference.type)
	const book = primary_id_index(reference)
	if (!type_number || book === -1) return { error: 'Invalid source or book.' }
	if (!encoding) return { error: 'This verse has no encoding yet.' }
	return {
		job: {
			source: type_number,
			book,
			chapter: reference.id_secondary,
			verse: reference.id_tertiary,
			encoding,
			previous_encoding: previous_encoding ?? '',
		},
	}
}
