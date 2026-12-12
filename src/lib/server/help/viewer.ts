import { and, eq, gt, isNull } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { sessions, users } from '$lib/server/db/schema';
import type { HelpViewer } from './access';

export async function readHelpViewer(sessionId: string | null | undefined): Promise<HelpViewer> {
	if (!sessionId) return null;
	const [viewer] = await getDb()
		.select({ role: users.role })
		.from(sessions)
		.innerJoin(users, eq(users.id, sessions.userId))
		.where(
			and(eq(sessions.id, sessionId), gt(sessions.expiresAt, new Date()), isNull(users.disabledAt))
		)
		.limit(1);
	return viewer ?? null;
}
