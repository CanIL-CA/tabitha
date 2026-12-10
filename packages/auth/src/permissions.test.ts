import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { get_user_permissions } from './permissions'

type UserRow = { id: number, email: string }
type PermissionRow = { id: number, app: string, permission: string }
type Grant = { user_id: number, permission_id: number }

type AuthTables = {
	readonly users: readonly UserRow[]
	readonly permissions?: readonly PermissionRow[]
	readonly grants?: readonly Grant[]
}

/**
 * An in-memory DB_Auth that answers get_user_permissions' query the way its LEFT JOINs would, from
 * plain tables and the parameters bound to it: one row per granted permission for the app, or one
 * row with a null permission when the user exists with none.
 */
function make_db_auth({ users, permissions = [], grants = [] }: AuthTables): D1DatabaseSession {
	function rows_for({ app, email }: { app: string, email: string }) {
		const user = users.find(candidate => candidate.email.toLowerCase() === email.toLowerCase())
		if (!user) return []

		const granted = grants
			.filter(({ user_id }) => user_id === user.id)
			.flatMap(({ permission_id }) => permissions.filter(({ id }) => id === permission_id))
			.map(({ app: permission_app, permission }) => permission_app === app ? permission : null)
		if (granted.length === 0) return [{ id: user.id, permission: null }]

		return granted.map(permission => ({ id: user.id, permission }))
	}

	const db_auth = {
		prepare: () => ({
			bind: (app: string, email: string) => ({
				all: async () => ({ results: rows_for({ app, email }) }),
			}),
		}),
	}
	return db_auth as unknown as D1DatabaseSession
}

const PERMISSIONS: PermissionRow[] = [
	{ id: 1, app: 'ontology', permission: 'PROTECTED_ACCESS' },
	{ id: 2, app: 'ontology', permission: 'ADD_CONCEPT' },
	{ id: 3, app: 'sources', permission: 'PROTECTED_ACCESS' },
	{ id: 4, app: 'ontology', permission: 'UPDATE_CONCEPT' },
	{ id: 5, app: 'ontology', permission: 'DELETE_CONCEPT' },
	{ id: 6, app: 'sources', permission: 'UPDATE_SOURCE' },
]

const EMAIL = 'user@example.com'

const NO_ONTOLOGY_PERMISSIONS = { has_protected_access: false, can_add: false, can_update: false }

describe('get_user_permissions', () => {
	it('returns no id and every flag false for an email that is not in Users', async () => {
		const db_auth = make_db_auth({ users: [] })

		expect(await get_user_permissions({ db_auth, email: EMAIL, app: 'ontology' })).toEqual({ id: undefined, permissions: NO_ONTOLOGY_PERMISSIONS })
	})

	it('returns the id with every flag false when the user has no grants', async () => {
		const db_auth = make_db_auth({ users: [{ id: 42, email: EMAIL }] })

		expect(await get_user_permissions({ db_auth, email: EMAIL, app: 'ontology' })).toEqual({ id: 42, permissions: NO_ONTOLOGY_PERMISSIONS })
	})

	it("sets only the flags granted by the requested app's permissions", async () => {
		const db_auth = make_db_auth({
			users: [{ id: 42, email: EMAIL }],
			permissions: PERMISSIONS,
			grants: [1, 2, 3].map(permission_id => ({ user_id: 42, permission_id })),
		})

		expect(await get_user_permissions({ db_auth, email: EMAIL, app: 'ontology' })).toEqual({ id: 42, permissions: { has_protected_access: true, can_add: true, can_update: false } })
		expect(await get_user_permissions({ db_auth, email: EMAIL, app: 'sources' })).toEqual({ id: 42, permissions: { has_protected_access: true, can_update: false } })
	})

	it.each([
		['ontology', 'PROTECTED_ACCESS', [1], { has_protected_access: true, can_add: false, can_update: false }],
		['ontology', 'ADD_CONCEPT', [2], { has_protected_access: false, can_add: true, can_update: false }],
		['ontology', 'UPDATE_CONCEPT', [4], { has_protected_access: false, can_add: false, can_update: true }],
		['sources', 'PROTECTED_ACCESS', [3], { has_protected_access: true, can_update: false }],
		['sources', 'UPDATE_SOURCE', [6], { has_protected_access: false, can_update: true }],
	] as const)('maps %s %s to its flag', async (app, _, permission_ids, expected) => {
		const db_auth = make_db_auth({
			users: [{ id: 42, email: EMAIL }],
			permissions: PERMISSIONS,
			grants: permission_ids.map(permission_id => ({ user_id: 42, permission_id })),
		})

		expect(await get_user_permissions({ db_auth, email: EMAIL, app })).toEqual({ id: 42, permissions: expected })
	})

	it('ignores a granted permission that no flag reads', async () => {
		const db_auth = make_db_auth({
			users: [{ id: 42, email: EMAIL }],
			permissions: PERMISSIONS,
			grants: [{ user_id: 42, permission_id: 5 }],
		})

		expect(await get_user_permissions({ db_auth, email: EMAIL, app: 'ontology' })).toEqual({ id: 42, permissions: NO_ONTOLOGY_PERMISSIONS })
	})

	it("returns the id with every flag false when every grant is for another app's", async () => {
		const db_auth = make_db_auth({
			users: [{ id: 42, email: EMAIL }],
			permissions: PERMISSIONS,
			grants: [{ user_id: 42, permission_id: 3 }],
		})

		expect(await get_user_permissions({ db_auth, email: EMAIL, app: 'ontology' })).toEqual({ id: 42, permissions: NO_ONTOLOGY_PERMISSIONS })
	})
})
