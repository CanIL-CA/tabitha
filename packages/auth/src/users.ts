import { get_user_permissions, type AppPermissions, type AuthApp } from './permissions'
import type { D1DatabaseSession } from '@cloudflare/workers-types'

export type UserInfo = {
	email: string
	name: string
	id?: number
}

export type AppUser<App extends AuthApp> = UserInfo & {
	permissions: AppPermissions<App>
}

export type OntologyUser = AppUser<'ontology'>
export type SourcesUser = AppUser<'sources'>

type GetAppUserOptions<App extends AuthApp> = {
	db_auth: D1DatabaseSession
	user: Omit<UserInfo, 'id'>
	app: App
}

export async function get_app_user<App extends AuthApp>({ db_auth, user, app }: GetAppUserOptions<App>): Promise<AppUser<App>> {
	return {
		email: user.email,
		name: user.name,
		...await get_user_permissions({ db_auth, email: user.email, app }),
	}
}

export async function get_user_names({ db_auth, user }: { db_auth: D1DatabaseSession, user: UserInfo | undefined }): Promise<Map<number, string>> {
	const sql = 'SELECT id, COALESCE(name, email) AS name FROM Users'
	const { results } = await db_auth.prepare(sql).all<{ id: number, name: string | null }>()
	const map = new Map(results.map(({ id, name }) => [id, name ?? '']))
	if (user?.id) {
		map.set(user.id, user.name ?? user.email ?? '')
	}
	return map
}
