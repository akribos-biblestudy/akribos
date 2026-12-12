import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { closeDb, getDb } from '../db/index.ts';
import { users, verseLists, verseListItems } from '../db/schema.ts';
import { createUser } from './users.ts';
import {
	addVerseToList,
	canDeleteItem,
	createVerseList,
	createVerseListWithVerse,
	loadVerseListItems,
	removeVerseFromList
} from './verse-lists.ts';

/**
 * Who may delete a verse-list item: the pure rule from issue #129, tested without a database first
 * (`canDeleteItem`), then exercised end to end through `removeVerseFromList` against a real one.
 */
describe('canDeleteItem', () => {
	it('lets the owner delete any item, regardless of who added it', () => {
		expect(
			canDeleteItem({ addedByUserId: 'someone-else' }, { userId: 'owner', isOwner: true })
		).toBe(true);
	});

	it('lets a collaborator delete only what they themselves added', () => {
		expect(canDeleteItem({ addedByUserId: 'me' }, { userId: 'me', isOwner: false })).toBe(true);
		expect(canDeleteItem({ addedByUserId: 'someone-else' }, { userId: 'me', isOwner: false })).toBe(
			false
		);
	});
});

describe('removeVerseFromList enforces the same rule against the database', () => {
	const db = getDb();
	const createdUserIds: string[] = [];

	async function makeUser(): Promise<string> {
		const email = `verse-list-spec-${randomUUID()}@example.com`;
		const result = await createUser(db, { email, password: 'a-fairly-good-password' });
		if (!result.ok) throw new Error('failed to create test user');
		createdUserIds.push(result.user.id);
		return result.user.id;
	}

	afterAll(async () => {
		for (const id of createdUserIds) {
			await db.delete(users).where(eq(users.id, id));
		}
		await closeDb();
	});

	it('rolls back a new collection if its first verse cannot be inserted', async () => {
		const ownerId = await makeUser();
		await expect(
			createVerseListWithVerse(db, ownerId, 'Erste Sammlung', {
				book: 43,
				chapter: 3,
				verse: 2 ** 31
			})
		).rejects.toThrow();
		expect(await db.select().from(verseLists).where(eq(verseLists.userId, ownerId))).toEqual([]);
	});

	it('saves every verse of a new selection and keeps removal inside the selected range', async () => {
		const userId = await makeUser();
		const reference = { book: 43, chapter: 3, verse: 16, verseEnd: 18 };
		const list = await createVerseListWithVerse(db, userId, 'Auswahl', reference);
		const verses = async () =>
			(await loadVerseListItems(db, list.id, null)).map((item) => item.verse);
		expect(await verses()).toEqual([16, 17, 18]);
		await removeVerseFromList(
			db,
			list.id,
			{ ...reference, verseEnd: 17 },
			{ userId, isOwner: true }
		);
		expect(await verses()).toEqual([18]);
	});

	it('adds complete ranges atomically, preserves existing items and serializes concurrent positions', async () => {
		const ownerId = await makeUser();
		const list = await createVerseList(db, ownerId, 'Versbereiche');
		await addVerseToList(db, list.id, { book: 43, chapter: 3, verse: 17 }, ownerId);
		await addVerseToList(db, list.id, { book: 43, chapter: 3, verse: 16, verseEnd: 18 }, ownerId);
		await Promise.all([
			addVerseToList(db, list.id, { book: 43, chapter: 3, verse: 19, verseEnd: 20 }, ownerId),
			addVerseToList(db, list.id, { book: 43, chapter: 3, verse: 21, verseEnd: 22 }, ownerId)
		]);
		const items = await loadVerseListItems(db, list.id, null);
		expect(items.map((item) => item.verse).sort((a, b) => a - b)).toEqual([
			16, 17, 18, 19, 20, 21, 22
		]);
		expect(items[0]!.verse).toBe(17);
		const positions = await db
			.select({ position: verseListItems.position })
			.from(verseListItems)
			.where(eq(verseListItems.listId, list.id));
		expect(new Set(positions.map((row) => row.position)).size).toBe(7);
	});

	it('reports only a collaborator’s own verses when clearing a shared range', async () => {
		const userId = await makeUser();
		const owner = await makeUser();
		const list = await createVerseListWithVerse(db, owner, 'Gemeinsam', {
			book: 43,
			chapter: 3,
			verse: 4
		});
		await addVerseToList(db, list.id, { book: 43, chapter: 3, verse: 5 }, userId);
		const removed = await removeVerseFromList(
			db,
			list.id,
			{ book: 43, chapter: 3, verse: 4, verseEnd: 5 },
			{ userId, isOwner: false }
		);
		expect(removed).toEqual([5]);
		expect((await loadVerseListItems(db, list.id, null)).map((item) => item.verse)).toEqual([4]);
	});

	it('refuses to remove a verse a collaborator did not add, but the owner can', async () => {
		const ownerId = await makeUser();
		const memberId = await makeUser();
		const list = await createVerseList(db, ownerId, 'Test list');

		// The owner adds one verse, the member adds another.
		await addVerseToList(db, list.id, { book: 43, chapter: 3, verse: 16 }, ownerId);
		await addVerseToList(db, list.id, { book: 1, chapter: 1, verse: 1 }, memberId);

		// The member cannot remove the owner's verse …
		await removeVerseFromList(
			db,
			list.id,
			{ book: 43, chapter: 3, verse: 16 },
			{ userId: memberId, isOwner: false }
		);
		let remaining = await loadVerseListItems(db, list.id, null);
		expect(remaining.map((item) => item.verse)).toEqual(expect.arrayContaining([16, 1]));

		// … but can remove their own.
		await removeVerseFromList(
			db,
			list.id,
			{ book: 1, chapter: 1, verse: 1 },
			{ userId: memberId, isOwner: false }
		);
		remaining = await loadVerseListItems(db, list.id, null);
		expect(remaining.map((item) => item.verse)).toEqual([16]);

		// The owner can remove anything, including a verse they did not add themselves.
		await removeVerseFromList(
			db,
			list.id,
			{ book: 43, chapter: 3, verse: 16 },
			{ userId: ownerId, isOwner: true }
		);
		remaining = await loadVerseListItems(db, list.id, null);
		expect(remaining).toHaveLength(0);

		await db.delete(verseLists).where(eq(verseLists.id, list.id));
	});

	it('records who added each item', async () => {
		const ownerId = await makeUser();
		const list = await createVerseList(db, ownerId, 'Test list');
		await addVerseToList(db, list.id, { book: 43, chapter: 3, verse: 16 }, ownerId);

		const [item] = await loadVerseListItems(db, list.id, null);
		expect(item?.addedByUserId).toBe(ownerId);

		await db.delete(verseLists).where(eq(verseLists.id, list.id));
	});
});
