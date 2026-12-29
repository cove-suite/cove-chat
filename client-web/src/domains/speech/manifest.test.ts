import { describe, expect, it } from 'vitest';

import { joinWords } from './engine/engine';
import { allLanguages, COMMIT, fixedChoice, HELPERS, MODELS, modelById, modelFor, modelLanguages } from './manifest';

const none = new Set<string>();

describe('speech manifest', () => {
	it('has a size and a hash for every file at one commit', () => {
		expect(COMMIT).toMatch(/^[0-9a-f]{40}$/);
		for (const f of [...MODELS, ...Object.values(HELPERS)]) {
			expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
			expect(f.size).toBeGreaterThan(500_000);
		}
	});

	it('picks the model of the plan for each language', () => {
		const ids = ['fa', 'ar', 'tr', 'az', 'ru', 'en', 'bn', 'de'].map((l) => modelFor(l, none)?.id);
		expect(ids).toEqual(['en-fa', 'ar', 'tr-az', 'tr-az', 'en-ru-uk', 'en-es-it-pt', 'bn', 'fr-de']);
	});

	it('reads English with a downloaded model that has it', () => {
		expect(modelFor('en', new Set(['en-fa']))?.id).toBe('en-fa');
		expect(modelFor('en', new Set(['ar', 'en-ru-uk']))?.id).toBe('en-ru-uk');
		expect(modelFor('en', new Set(['en-fa', 'en-es-it-pt']))?.id).toBe('en-es-it-pt');
	});

	it('without language finding takes the only model, else the app language', () => {
		expect(fixedChoice('ru', new Set(['tr-az']))).toMatchObject({ model: { id: 'tr-az' }, lang: 'tr' });
		expect(fixedChoice('ru', new Set(['tr-az', 'ar']))).toMatchObject({ model: { id: 'en-ru-uk' }, lang: 'ru' });
		expect(fixedChoice('fa', none)).toMatchObject({ model: { id: 'en-fa' }, lang: 'fa' });
	});

	it('lists languages for showing and for finding', () => {
		expect(modelLanguages(modelById('en-fa')!)).toEqual(['fa', 'en']);
		expect(modelLanguages(modelById('ar')!)).toEqual(['ar']);
		expect(allLanguages('tr')[0]).toBe('tr');
		expect(new Set(allLanguages('en')).size).toBe(allLanguages('en').length);
	});

	it('joins words, paragraphs included', () => {
		expect(joinWords([{ text: 'One' }, { text: 'two.' }, { text: '\n\n', join: true }, { text: 'ab' }, { text: 'cd', join: true }])).toBe('One two.\n\nabcd');
	});
});
