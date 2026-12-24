import { describe, expect, it } from 'vitest';

import ar from './ar.json';
import en from './en.json';
import fa from './fa.json';
import ru from './ru.json';
import tr from './tr.json';

// Plural forms differ per language, so counted words are compared without their suffix.
function keys(obj: Record<string, unknown>, prefix = ''): string[] {
	const all = Object.entries(obj).flatMap(([k, v]) =>
		v && typeof v === 'object' ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k.replace(/_(zero|one|two|few|many|other)$/, '')}`],
	);
	return [...new Set(all)];
}

describe('plugin strings', () => {
	it.each([
		['fa', fa],
		['ar', ar],
		['ru', ru],
		['tr', tr],
	])('%s has the same keys as English', (_name, file) => {
		expect(keys(file).sort()).toEqual(keys(en).sort());
	});

	it('has a text for every error the plugin routes answer', () => {
		const codes = ['bad_zip', 'too_large', 'too_many_files', 'unsafe_path', 'zip_bomb', 'nested_archive', 'unknown_file', 'missing_file', 'manifest_invalid', 'pack_invalid', 'image_invalid', 'theme_invalid', 'checksum_mismatch', 'bad_signature', 'unsigned'];
		const errors = ['bot_changed', 'busy', 'changed', 'conflict', 'failed', 'no_file', 'not_found', 'not_newer', 'other_plugin', 'owned', 'permissions_changed', 'server_too_old', ...codes.map((c) => `package_${c}`)];
		for (const file of [en, fa, ar, ru, tr]) expect(Object.keys(file.plugins.errors).sort()).toEqual([...errors].sort());
	});
});
