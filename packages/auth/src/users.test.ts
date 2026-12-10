import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { get_app_user, get_user_names, type UserInfo } from './users'

type UserRow = { id: number, email: string, name: string | null }
type PermissionRow = { id: number, app: string, permission: string }
type Grant = { user_id: number, permission_id: number }

type AuthTables = {
	readonly users: readonly UserRow[]
	readonly permissions?: readonly PermissionRow[]
	readonly grants?: readonly Grant[]
}

/**
 * An in-memory DB_Auth that answers the two queries users.ts asks, from plain tables: the bound
 * per-app permission query get_app_user makes through get_user_permissions, and get_user_names'
 * unbound list of every user.
 */
function make_db_auth({ users, permissions = [], grants = [] }: AuthTables): D1DatabaseSession {
	function permission_rows({ app, email }: { app: string, email: string }) {
		const user = users.find(candidate => candidate.email.toLowerCase() === email.toLowerCase())
		if (!user) return []

		const granted = grants
			.filter(({ user_id }) => user_id === user.id)
			.flatMap(({ permission_id }) => permissions.filter(({ id, app: permission_app }) => id === permission_id && permission_app === app))
		if (granted.length === 0) return [{ id: user.id, permission: null }]

		return granted.map(({ permission }) => ({ id: user.id, permission }))
	}

	function name_rows() {
		return users.map(({ id, name, email }) => ({ id, name: name ?? email }))
	}

	const db_auth = {
		prepare: () => ({
			bind: (app: string, email: string) => ({
				all: async () => ({ results: permission_rows({ app, email }) }),
			}),
			all: async () => ({ results: name_rows() }),
		}),
	}
	return db_auth as unknown as D1DatabaseSession
}

const PERMISSIONS: PermissionRow[] = [
	{ id: 1, app: 'ontology', permission: 'PROTECTED_ACCESS' },
	{ id: 2, app: 'ontology', permission: 'ADD_CONCEPT' },
	{ id: 3, app: 'sources', permission: 'UPDATE_SOURCE' },
]

const SIGNED_IN = { email: 'me@example.com', name: 'Me' }

describe('get_app_user', () => {
	it("returns the session's email and name with the user's id and the requested app's flags", async () => {
		const db_auth = make_db_auth({
			users: [{ id: 7, email: SIGNED_IN.email, name: 'Stale Name' }],
			permissions: PERMISSIONS,
			grants: [1, 2, 3].map(permission_id => ({ user_id: 7, permission_id })),
		})

		expect(await get_app_user({ db_auth, user: SIGNED_IN, app: 'ontology' })).toEqual({
			...SIGNED_IN,
			id: 7,
			permissions: { has_protected_access: true, can_add: true, can_update: false },
		})
		expect(await get_app_user({ db_auth, user: SIGNED_IN, app: 'sources' })).toEqual({
			...SIGNED_IN,
			id: 7,
			permissions: { has_protected_access: false, can_update: true },
		})
	})

	it('returns no id and every flag false for a signed-in email that is not in Users', async () => {
		const db_auth = make_db_auth({ users: [] })

		expect(await get_app_user({ db_auth, user: SIGNED_IN, app: 'sources' })).toEqual({
			...SIGNED_IN,
			id: undefined,
			permissions: { has_protected_access: false, can_update: false },
		})
	})
})

describe('get_user_names', () => {
	const current_user: UserInfo = { id: 7, ...SIGNED_IN }
	const user_without_id: UserInfo = { email: 'nobody@example.com', name: 'Nobody' }

	it('returns an empty map when there are no users and the current user has no id', async () => {
		const db_auth = make_db_auth({ users: [] })

		expect(await get_user_names({ db_auth, user: user_without_id })).toEqual(new Map())
	})

	it('maps each user id to its name, or its email when it has no name', async () => {
		const db_auth = make_db_auth({ users: [{ id: 1, email: 'a@example.com', name: 'Alice' }, { id: 2, email: 'bob@example.com', name: null }] })

		expect(await get_user_names({ db_auth, user: user_without_id })).toEqual(new Map([[1, 'Alice'], [2, 'bob@example.com']]))
	})

	it('uses an empty string when the user has neither a name nor an email', async () => {
		const db_auth = make_db_auth({ users: [{ id: 1, email: '', name: null }] })

		const result = await get_user_names({ db_auth, user: user_without_id })

		expect(result.get(1)).toBe('')
	})

	it('adds the current user alongside the database rows', async () => {
		const db_auth = make_db_auth({ users: [{ id: 1, email: 'a@example.com', name: 'Alice' }] })

		expect(await get_user_names({ db_auth, user: current_user })).toEqual(new Map([[1, 'Alice'], [7, 'Me']]))
	})

	it("uses the current user's session name over the database row", async () => {
		const db_auth = make_db_auth({ users: [{ id: 7, email: SIGNED_IN.email, name: 'Stale Name' }] })

		const result = await get_user_names({ db_auth, user: current_user })

		expect(result.get(7)).toBe('Me')
	})

	it("falls back to the current user's email when their session has no name", async () => {
		const db_auth = make_db_auth({ users: [] })
		const user_without_name = { ...current_user, name: undefined as unknown as string }

		const result = await get_user_names({ db_auth, user: user_without_name })

		expect(result.get(7)).toBe(SIGNED_IN.email)
	})
})
