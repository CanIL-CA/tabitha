import { SOURCE_TEXTS } from '@tabitha/domain'
import type { SourceType } from '@tabitha/types'

// The registry, not database content, says which source texts exist (docs/decisions/0028-per-text-sources-databases.md).
export function GET() {
	const results: SourceType[] = SOURCE_TEXTS.map(type => ({ type }))
	return Response.json(results)
}
