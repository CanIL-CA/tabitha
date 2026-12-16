import { list_backups } from '#lib/server/backups.js'
import type { RequestHandler } from './$types'

// Every text's backups in one list, each text's newest first, in the same shape as the Ontology's
// /downloads plus `type`.
export async function GET({ locals: { source_db } }: Parameters<RequestHandler>[0]) {
	const source_texts = await list_backups({ source_db })
	return Response.json(source_texts.flatMap(({ backups }) => backups))
}
