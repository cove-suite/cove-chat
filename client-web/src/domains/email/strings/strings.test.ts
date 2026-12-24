import { describe, expect, it } from 'vitest';

import ar from './ar.json';
import en from './en.json';
import fa from './fa.json';
import ru from './ru.json';
import tr from './tr.json';

function keys(obj: Record<string, unknown>, prefix = ''): string[] {
	return Object.entries(obj).flatMap(([k, v]) =>
		v && typeof v === 'object' ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
	);
}

describe('email strings', () => {
	it.each([
		['fa', fa],
		['ar', ar],
		['ru', ru],
		['tr', tr],
	])('%s has the same keys as English', (_name, file) => {
		expect(keys(file).sort()).toEqual(keys(en).sort());
	});

	it('has a text for every error the email routes answer', () => {
		const codes = ['address', 'code', 'code_expired', 'internal', 'invalid_json', 'limit', 'none', 'off', 'password_long', 'test_first', 'unconfirmed', 'wait', 'host', 'port', 'security', 'username', 'from', 'server_url', 'connect', 'tls', 'auth', 'refused'];
		for (const file of [en, fa, ar, ru, tr]) expect(Object.keys(file.email.errors).sort()).toEqual([...codes].sort());
	});
});
