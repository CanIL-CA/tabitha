import { error } from '@sveltejs/kit'
import { approve_how_to_change, transform_how_to_changes_with_users } from '#lib/server/how_to/how_to.js'
import type { RequestHandler } from './$types'

export async function POST({ params, locals }: Parameters<RequestHandler>[0]) {
	const id = Number(params.id)
	if (!Number.isInteger(id)) {
		throw error(400, `Invalid change id '${params.id}'.`)
	}

	const approved = await approve_how_to_change({ db: locals.db_ontology, user: locals.user!, id })
	const [change] = await transform_how_to_changes_with_users({ changes: [approved], locals })
	return Response.json({ change })
}
