import { browser } from '$app/env'
import type { LayoutLoad } from './$types'

// Resolved once here rather than by every date-displaying page, and only ever from the browser's own
// Intl data: the server can't know the visitor's locale or time zone, and this universal load reruns
// in the browser right after SSR. Spreads `data` (the sibling +layout.server.ts's return value) back
// in, since a universal load's return value otherwise replaces the server load's.
export function load({ data }: Parameters<LayoutLoad>[0]) {
	const locale = browser ? navigator.language : 'en-US'
	const time_zone = browser ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC'

	return { ...data, locale, time_zone }
}
