import { TARGET_PROJECTS } from '@tabitha/domain/target'

export function GET() {
	return Response.json(TARGET_PROJECTS)
}
