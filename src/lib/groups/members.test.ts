import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import {
	buildMemberRows,
	lastActivityByUser,
	memberActions,
	memberErrorMessage,
	type MemberRow
} from './members.js';

const participants = [
	{ id: 'pa', name: 'Zoe', user: 'u-zoe' },
	{ id: 'pb', name: 'Abe', user: 'u-abe' },
	{ id: 'pg', name: 'Gus', user: '' }
];

describe('lastActivityByUser', () => {
	it('keeps the newest row of each account and skips system rows', () => {
		const latest = lastActivityByUser([
			{ user: 'u-abe', time: '2026-12-10 09:00:00.000Z' },
			{ user: 'u-abe', time: '2026-12-12 18:30:00.000Z' },
			{ user: 'u-zoe', time: '2026-12-11 12:00:00.000Z' },
			{ user: 'u-abe', time: '2026-12-11 08:00:00.000Z' },
			{ user: '', time: '2026-12-13 00:00:00.000Z' }
		]);
		expect([...latest.entries()]).toEqual([
			['u-abe', Date.UTC(2026, 11, 12, 18, 30)],
			['u-zoe', Date.UTC(2026, 11, 11, 12)]
		]);
	});

	it('ignores a time it cannot read', () => {
		expect(lastActivityByUser([{ user: 'u-abe', time: 'soon' }]).size).toBe(0);
	});
});

describe('buildMemberRows', () => {
	it('says when each member last did something, null when the log has nothing', () => {
		const rows = buildMemberRows({
			group: { owner: 'u-zoe', members: ['u-zoe', 'u-abe'] },
			participants,
			userId: 'u-zoe',
			activities: [{ user: 'u-abe', time: '2026-12-12 18:30:00.000Z' }]
		});
		expect(rows.map((r) => [r.userId, r.lastActiveAt])).toEqual([
			['u-zoe', null],
			['u-abe', Date.UTC(2026, 11, 12, 18, 30)]
		]);
	});

	it('names members after their participants, owner first, unnamed members last', () => {
		const rows = buildMemberRows({
			group: { owner: 'u-zoe', members: ['u-nobody', 'u-abe', 'u-zoe'] },
			participants,
			userId: 'u-abe'
		});
		expect(rows.map((r) => [r.userId, r.name])).toEqual([
			['u-zoe', 'Zoe'],
			['u-abe', 'Abe'],
			['u-nobody', null]
		]);
		expect(rows[0]).toMatchObject({ isOwner: true, isYou: false, participantId: 'pa' });
		expect(rows[1]).toMatchObject({ isOwner: false, isYou: true });
		expect(rows[2].participantId).toBeNull();
	});

	it('does not list guests as members', () => {
		const rows = buildMemberRows({
			group: { owner: 'u-zoe', members: ['u-zoe'] },
			participants,
			userId: 'u-zoe'
		});
		expect(rows).toHaveLength(1);
	});
});

describe('memberActions', () => {
	const row = (overrides: Partial<MemberRow>): MemberRow => ({
		userId: 'u',
		participantId: 'p',
		name: 'N',
		isOwner: false,
		isYou: false,
		lastActiveAt: null,
		...overrides
	});

	it('gives the owner every action on other members', () => {
		expect(memberActions(row({}), true, true)).toEqual(['makeOwner', 'unlink', 'remove']);
		expect(memberActions(row({ participantId: null, name: null }), true, true)).toEqual([
			'makeOwner',
			'link',
			'remove'
		]);
	});

	it('offers linking only when there is a guest to link to', () => {
		expect(memberActions(row({ participantId: null, name: null }), true, false)).toEqual([
			'makeOwner',
			'remove'
		]);
	});

	it('lets anyone change their own link but not remove or promote themselves', () => {
		expect(memberActions(row({ isYou: true }), false, true)).toEqual(['unlink']);
		expect(memberActions(row({ isYou: true, isOwner: true }), true, true)).toEqual(['unlink']);
		expect(memberActions(row({ isYou: true, participantId: null }), false, true)).toEqual(['link']);
	});

	it('gives a plain member nothing on other members', () => {
		expect(memberActions(row({}), false, true)).toEqual([]);
	});
});

describe('memberErrorMessage', () => {
	const failure = (status: number, data: Record<string, { code: string }> = {}) =>
		new ClientResponseError({ status, response: { data } });

	it('explains the server codes', () => {
		expect(memberErrorMessage(failure(409, { owner: { code: 'ownerMustTransfer' } }), 'x')).toMatch(
			/owner before you leave/
		);
		expect(
			memberErrorMessage(failure(409, { userId: { code: 'userHasParticipant' } }), 'x')
		).toMatch(/already has a participant/);
	});

	it('falls back on the status, then on the given text', () => {
		expect(memberErrorMessage(failure(403), 'x')).toMatch(/owner/);
		expect(memberErrorMessage(failure(404), 'x')).toMatch(/no longer/);
		expect(memberErrorMessage(failure(500), 'Could not.')).toBe('Could not.');
		expect(memberErrorMessage(failure(429), 'x')).toMatch(/Too many/);
		expect(memberErrorMessage(failure(0), 'x')).toMatch(/offline/);
	});
});
