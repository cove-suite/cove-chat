import { describe, expect, it } from 'vitest';
import type { Channel } from '@/types/api';
import { composerRestriction } from './composer-restriction';

const base = { id: 'c1', name: 'Team', members: ['a', 'b', 'c'] } as unknown as Channel;
const system = { id: 'c2', name: '', members: ['a', 'system:cove'], member_system: { 'system:cove': true } } as unknown as Channel;

describe('composerRestriction', () => {
	it('lets people write in an ordinary chat', () => {
		expect(composerRestriction(base, false)).toBeNull();
	});
	it('explains the system conversation', () => {
		expect(composerRestriction(system, false)).toBe('system');
	});
	it('explains a blocked person', () => {
		expect(composerRestriction(base, true)).toBe('blocked');
	});
	const dm = (extra: object) => ({ id: 'c3', name: '', members: ['me', 'x'], ...extra }) as unknown as Channel;
	it('tells a blocked bot from a blocked person', () => {
		expect(composerRestriction(dm({ member_bots: { x: true } }), true, 'x')).toBe('blockedBot');
		expect(composerRestriction(dm({}), true, 'x')).toBe('blocked');
	});
	it('puts a deleted account before a block', () => {
		expect(composerRestriction(dm({ member_statuses: { x: 'deleted' }, member_bots: { x: true } }), true, 'x')).toBe('deleted');
	});
});
