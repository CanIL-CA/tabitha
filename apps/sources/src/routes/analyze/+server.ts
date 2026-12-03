import { PUBLIC_EDITOR_API_HOST } from '$app/env/public'
import { create_editor_client } from '@tabitha/api-client'
import { CATEGORY_ABBREVIATIONS } from '#lib/encoding/lookups.js'
import { transform_features_to_codes } from '#lib/encoding/features.js'
import { DEFAULT_SOURCE_TEXT } from '@tabitha/domain'
import type { RequestHandler } from './$types'
import type { EditorAnalyzedEntity, SourceEntity, AnalysisResult } from '@tabitha/types'

const editor_client = create_editor_client({ base_url: PUBLIC_EDITOR_API_HOST })

export async function GET({ locals: { source_db }, url: { searchParams } }: Parameters<RequestHandler>[0]) {
	const text = searchParams.get('text') ?? ''

	const api_result = await editor_client.analyze_text(sanitize_input(text))
	if (!api_result) {
		throw new Error('Analyze API request failed')
	}

	const source_entities = api_result.source_entities.map(transform_api_entity)
	const source_entities_with_features = await transform_features_to_codes({ db: source_db(DEFAULT_SOURCE_TEXT), source_entities })

	const result: AnalysisResult = {
		...api_result,
		source_entities: source_entities_with_features,
	}
	return Response.json(result)
}

function transform_api_entity(api_entity: EditorAnalyzedEntity): SourceEntity {
	const { category, value, features, concept, pairing_concept, pairing_type, noun_list_index } = api_entity
	return {
		category,
		category_abbr: CATEGORY_ABBREVIATIONS.get(category) || '',
		value,
		features,
		feature_codes: '',
		noun_list_index,
		concept,
		pairing_concept,
		pairing_type,
	}
}

function sanitize_input(text: string): string {
	return text.replaceAll('\n', ' ')
}
