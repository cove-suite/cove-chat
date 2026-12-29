import { describe, expect, it } from 'vitest';

import type { ChannelCommand } from '../types/bots.types';
import { foldCommand, isLabelName, labelDescription, labelName } from './command-labels';
import { filterCommands, parseSlashInput, slashQuery, usageLine } from './slash-command';

interface Cases {
	fold: { in: string; out: string }[];
	valid: string[];
	invalid: string[];
}

// Loaded by pattern, not imported: the Docker image is built from client-web alone, where the shared file is missing.
const files = import.meta.glob<Cases>('../../../../../docs/command-label-cases.json', { eager: true, import: 'default' });
const cases = Object.values(files)[0] ?? { fold: [], valid: [], invalid: [] };

describe('shared command label cases', () => {
	it('finds the shared cases', () => {
		expect(cases.fold.length).toBeGreaterThan(0);
	});
	it.each(cases.fold)('folds $in', ({ in: input, out }) => {
		expect(foldCommand(input)).toBe(out);
	});
	it.each(cases.valid)('accepts %j', (name) => {
		expect(isLabelName(name)).toBe(true);
	});
	it.each(cases.invalid)('refuses %j', (name) => {
		expect(isLabelName(name)).toBe(false);
	});
});

const cmd = (name: string, labels?: ChannelCommand['labels'], bot = 'ops'): ChannelCommand => ({
	bot_id: bot + '-id',
	bot_username: bot,
	name,
	description: name + ' description',
	labels,
});

describe('commands in other languages', () => {
	const task = cmd('task', { fa: { name: 'کار', description: 'یک کار تازه' }, ru: { name: 'Задача' } });
	const walk = cmd('walk', { fa: { name: 'می‌روم' } });
	const cmds = [task, walk];
	const found = (text: string, list = cmds) => {
		const r = parseSlashInput(text, list, undefined, 'fa');
		return r.status === 'none' ? null : r.command.name;
	};

	it('shows the label of the app language, else the normal text', () => {
		expect([labelName(task, 'fa'), labelDescription(task, 'fa')]).toEqual(['کار', 'یک کار تازه']);
		expect([labelName(task, 'ru'), labelDescription(task, 'ru')]).toEqual(['Задача', 'task description']);
		expect([labelName(task, 'tr'), labelDescription(task, 'tr')]).toEqual(['task', 'task description']);
		expect(usageLine(task, 'fa')).toBe('/کار');
	});

	it('suggests by label, a-z name or another language while typing', () => {
		expect(slashQuery('/کا')).toBe('کا');
		expect(slashQuery('/می‌')).toBe('می‌');
		for (const q of ['کا', 'كا', 'ta', 'зада']) expect(filterCommands(cmds, q, 'fa')).toEqual([task]);
		expect(filterCommands(cmds, 'میرو', 'en')).toEqual([walk]);
	});

	it('parses both names, Arabic letters and a missing ZWNJ', () => {
		for (const text of ['/task', '/کار', '/كار', '/ЗАДАЧА', '/کار@ops']) expect(found(text)).toBe('task');
		expect(found('/میروم')).toBe('walk');
		expect(found('/کار@nobody')).toBeNull();
	});

	it('lets an exact a-z name win over a label', () => {
		expect(found('/walk', [cmd('task', { en: { name: 'walk' } }), walk])).toBe('walk');
	});

	it('leaves unknown words and unlabelled commands as before', () => {
		expect(found('/ناشناس متن')).toBeNull();
		expect(found('/کار', [cmd('task')])).toBeNull();
		expect(found('/task', [cmd('task')])).toBe('task');
	});

	it('ignores malformed labels', () => {
		for (const labels of ['x', 5, null, { fa: null }, { fa: { name: 7, description: 3 } }, { fa: { name: 'a b' } }]) {
			const bad = cmd('task', labels as never);
			expect([labelName(bad, 'fa'), labelDescription(bad, 'fa')]).toEqual(['task', 'task description']);
			expect(filterCommands([bad], 'ta', 'fa')).toEqual([bad]);
			expect(found('/task', [bad])).toBe('task');
		}
	});
});
