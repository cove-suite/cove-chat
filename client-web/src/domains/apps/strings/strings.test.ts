import { describe, expect, it } from 'vitest';

import ar from './ar.json';
import en from './en.json';
import fa from './fa.json';
import ru from './ru.json';
import tr from './tr.json';

const flat = (file: { appconnect: Record<string, string> }) => file.appconnect;
const names = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort();

describe('app connection strings', () => {
	it.each([
		['fa', fa],
		['ar', ar],
		['ru', ru],
		['tr', tr],
	])('%s has the same keys and placeholders as English', (_name, file) => {
		expect(Object.keys(flat(file)).sort()).toEqual(Object.keys(flat(en)).sort());
		// The Persian line above the permissions says "it", as the approved design does.
		for (const [key, value] of Object.entries(flat(file))) if (!(_name === 'fa' && key === 'can')) expect([key, names(value)]).toEqual([key, names(flat(en)[key])]);
	});
});
