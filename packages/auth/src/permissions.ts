import type { D1DatabaseSession } from '@cloudflare/workers-types'

/** For each app (a `Permissions.app` value): each flag the app reads, and the `Permissions.permission` name that grants it. */
const APP_PERMISSIONS = {
	ontology: {
		has_protected_access: 'PROTECTED_ACCESS',
		can_add: 'ADD_CONCEPT',
		can_update: 'UPDATE_CONCEPT',
	},
	sources: {
		has_protected_access: 'PROTECTED_ACCESS',
		can_update: 'UPDATE_SOURCE',
	},
} as const satisfies Record<string, Record<string, string>>

export type AuthApp = keyof typeof APP_PERMISSIONS

export type AppPermissions<App extends AuthApp> = {
	readonly [Flag in keyof typeof APP_PERMISSIONS[App]]: boolean
}

export type OntologyPermissions = AppPermissions<'ontology'>
export type SourcesPermissions = AppPermissions<'sources'>

type UserPermissions<App extends AuthApp> = {
	/** The user's `Users.id`, or undefined when no one has been granted anything under this email. */
	id: number | undefined
	permissions: AppPermissions<App>
}

type GetUserPermissionsOptions<App extends AuthApp> = {
	db_auth: D1DatabaseSession
	email: string
	app: App
}

export async function get_user_permissions<App extends AuthApp>({ db_auth, email, app }: GetUserPermissionsOptions<App>): Promise<UserPermissions<App>> {
	const sql = `
		SELECT u.id, p.permission
		FROM Users u
		LEFT JOIN User_Permissions up ON up.user_id = u.id
		LEFT JOIN Permissions p ON p.id = up.permission_id AND p.app = ?
		WHERE u.email = ? COLLATE NOCASE
	`
	const { results } = await db_auth.prepare(sql).bind(app, email).all<{ id: number, permission: string | null }>()
	const granted = new Set(results.map(({ permission }) => permission))

	const flag_entries = Object.entries(APP_PERMISSIONS[app]).map(([flag, permission]) => [flag, granted.has(permission)])

	return {
		id: results[0]?.id,
		permissions: Object.fromEntries(flag_entries) as AppPermissions<App>,
	}
}
