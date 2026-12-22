type SchedulerAuthorizationOptions = {
	readonly authorization_header: string | null
	readonly expected_token: string | undefined
}

/**
 * Whether a request carries the `SCHEDULER_TOKEN` that the `scheduler` Worker and the apps it calls share
 * (docs/decisions/0018-scheduled-work-via-scheduler-worker.md). An unset token never authorizes anything,
 * so a missing secret can't be matched by a missing or empty header. The comparison doesn't short-circuit
 * on the first differing character.
 */
export function is_scheduler_authorized({ authorization_header, expected_token }: SchedulerAuthorizationOptions): boolean {
	if (!expected_token) return false

	const expected = `Bearer ${expected_token}`
	const received = authorization_header ?? ''
	if (received.length !== expected.length) return false

	let difference = 0
	for (let i = 0; i < expected.length; i++) {
		difference |= expected.charCodeAt(i) ^ received.charCodeAt(i)
	}
	return difference === 0
}
