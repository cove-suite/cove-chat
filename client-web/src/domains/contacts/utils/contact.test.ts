import { describe, expect, it } from 'vitest';

import { filterCandidates, pickerCandidates } from './candidates';
import { buildContactBody, cardSubline, contactSummary, mailHref, offeredFields, parseContactBody, shownAddress, telHref, validEmail, validPhone } from './contact';

const target = { id: 'u1', username: 'deniz', domain: 'cove.example.org' };
const body = (o: Record<string, unknown>) => JSON.stringify({ v: 1, user_id: 'u1', username: 'deniz', domain: 'cove.example.org', ...o });

describe('parseContactBody', () => {
	it('reads a card with and without details', () => {
		expect(parseContactBody(body({}))).toEqual({ v: 1, user_id: 'u1', username: 'deniz', domain: 'cove.example.org' });
		expect(parseContactBody(body({ phone: '+905320000000', email: 'd@example.org' }))).toMatchObject({ phone: '+905320000000', email: 'd@example.org' });
	});
	it('refuses a body that is not a card', () => {
		for (const bad of [undefined, '', 'x', '[]', 'null', body({ v: 2 }), body({ user_id: '' }), body({ username: 3 }), '{"v":1}']) {
			expect(parseContactBody(bad as string | undefined)).toBeNull();
		}
	});
	it('drops empty or oversized detail fields', () => {
		const c = parseContactBody(body({ phone: '', email: 'a'.repeat(300) }));
		expect(c?.phone).toBeUndefined();
		expect(c?.email).toBeUndefined();
	});
});

describe('field selection', () => {
	const details = { phone: '+905320000000', email: 'd@example.org' };
	it('lists only the saved fields', () => {
		expect(offeredFields(undefined)).toEqual([]);
		expect(offeredFields({ phone: '', email: '' })).toEqual([]);
		expect(offeredFields({ phone: '+90', email: '' })).toEqual(['phone']);
		expect(offeredFields(details)).toEqual(['phone', 'email']);
	});
	it('an own card carries only what is ticked', () => {
		expect(JSON.parse(buildContactBody(target, true, details))).toEqual({ v: 1, user_id: 'u1', username: 'deniz', domain: 'cove.example.org' });
		expect(JSON.parse(buildContactBody(target, true, details, { phone: true, email: false }))).toMatchObject({ phone: '+905320000000' });
		expect(JSON.parse(buildContactBody(target, true, details, { phone: true, email: false })).email).toBeUndefined();
		expect(JSON.parse(buildContactBody(target, true, details, { phone: true, email: true }))).toMatchObject({ phone: '+905320000000', email: 'd@example.org' });
	});
	it('a field that is not saved cannot be ticked into the card', () => {
		expect(JSON.parse(buildContactBody(target, true, { phone: '', email: 'd@example.org' }, { phone: true, email: true })).phone).toBeUndefined();
	});
	it("someone else's card never carries phone or email", () => {
		const b = JSON.parse(buildContactBody(target, false, details, { phone: true, email: true }));
		expect(b.phone).toBeUndefined();
		expect(b.email).toBeUndefined();
	});
});

describe('validation and links', () => {
	it('accepts and refuses phone numbers like the server', () => {
		for (const ok of ['', '+90 (532) 000-00 00', '12345', '+1 555 0100']) expect(validPhone(ok)).toBe(true);
		for (const bad of ['123', 'call me please', '555+1234', '1'.repeat(21), '1234567890123456']) expect(validPhone(bad)).toBe(false);
	});
	it('accepts and refuses email addresses', () => {
		for (const ok of ['', 'a@b.co', 'first.last@example.org']) expect(validEmail(ok)).toBe(true);
		for (const bad of ['a', 'a@b', 'a b@c.de', 'Ali <a@b.co>', `${'a'.repeat(250)}@b.co`]) expect(validEmail(bad)).toBe(false);
	});
	it('builds tel and mailto links', () => {
		expect(telHref('+90 (532) 000-00 00')).toBe('tel:+905320000000');
		expect(mailHref('d@example.org')).toBe('mailto:d@example.org');
	});
	it('shows name@server only for another server', () => {
		expect(shownAddress('ali', 'a.org', 'a.org')).toBe('ali');
		expect(shownAddress('jonas', 'talk.example.org', 'a.org')).toBe('jonas@talk.example.org');
	});
	it('summarises a card by its name', () => {
		expect(contactSummary(body({}))).toBe('deniz');
		expect(contactSummary('nope')).toBe('');
	});
});

describe('picker candidates', () => {
	const me = { id: 'me', domain: 'cove.example.org' };
	const friend = (id: string, name: string, extra = {}) => ({ from_user_id: 'me', to_user_id: id, type: 'friend' as const, user: { id, username: name, domain: 'cove.example.org', status: 'online', ...extra } });
	const channel = {
		id: 'c1',
		name: 'general',
		members: ['me', 'f1', 'm1', 'r1', 'sys'],
		member_names: { me: 'deniz', f1: 'mina', m1: 'sara', r1: 'jonas', sys: 'Cove' },
		member_avatars: { m1: 'av1' },
		member_remote: { r1: true },
		member_domains: { r1: 'talk.example.org' },
		member_system: { sys: true },
	} as never;
	it('lists friends first, then members, never the sender, the system account or a duplicate', () => {
		const list = pickerCandidates([friend('f1', 'mina') as never, { from_user_id: 'me', to_user_id: 'x', type: 'blocked' } as never], channel, me);
		expect(list.map((c) => [c.username, c.group])).toEqual([
			['mina', 'friends'],
			['sara', 'chat'],
			['jonas', 'chat'],
		]);
		expect(list[1]).toMatchObject({ domain: 'cove.example.org', avatarId: 'av1', remote: false });
		expect(list[2]).toMatchObject({ domain: 'talk.example.org', remote: true });
	});
	it('filters by name or address', () => {
		const list = pickerCandidates([friend('f1', 'mina') as never], channel, me);
		expect(filterCandidates(list, 'SA').map((c) => c.username)).toEqual(['sara']);
		expect(filterCandidates(list, 'talk.example').map((c) => c.username)).toEqual(['jonas']);
		expect(filterCandidates(list, '  ')).toHaveLength(3);
	});
});

describe('cardSubline', () => {
	const base = { deleted: false, remote: false, domain: 'cove.example.org', ownDomain: 'cove.example.org', mine: false, received: false };
	it('prefers the other server, then a received phone, then "Your card", else nothing', () => {
		expect(cardSubline({ ...base, remote: true, domain: 'talk.example.org', received: true, phone: '+1 555 0100' })).toEqual({ kind: 'server', value: 'talk.example.org' });
		expect(cardSubline({ ...base, received: true, phone: '+1 555 0100' })).toEqual({ kind: 'phone', value: '+1 555 0100' });
		expect(cardSubline({ ...base, mine: true })).toEqual({ kind: 'self' });
		expect(cardSubline(base)).toBeNull();
	});
	it('never shows this server or anything for a deleted account', () => {
		expect(cardSubline({ ...base, remote: true })).toBeNull();
		expect(cardSubline({ ...base, deleted: true, mine: true })).toBeNull();
	});
});
