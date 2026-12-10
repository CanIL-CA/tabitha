import type { SourcesUser } from '@tabitha/auth'
import type { LayoutServerLoadEvent } from './$types'

type LayoutData = {
	user: SourcesUser | undefined
}

export function load({ locals }: LayoutServerLoadEvent): LayoutData {
	return { user: locals.user }
}
