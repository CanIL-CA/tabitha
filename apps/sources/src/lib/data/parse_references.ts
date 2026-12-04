import { is_json_object, type BodyProblem } from '@tabitha/api-client'
import type { Reference } from '@tabitha/types'

/** The body `/lookup/status` and `/lookup/encoded` take: a JSON array of verse references. */
export function parse_references(body: unknown): Reference[] | BodyProblem {
	if (!Array.isArray(body) || !body.every(is_reference)) {
		return { problem: 'Send a JSON array of references, each with type, id_primary, id_secondary and id_tertiary' }
	}

	return body
}

function is_reference(item: unknown): item is Reference {
	return is_json_object(item)
		&& typeof item.type === 'string'
		&& typeof item.id_primary === 'string'
		&& Number.isInteger(item.id_secondary)
		&& Number.isInteger(item.id_tertiary)
}
