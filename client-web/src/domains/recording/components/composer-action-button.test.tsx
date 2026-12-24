import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import { ComposerActionButton } from './composer-action-button';

const animated: Keyframe[][] = [];

beforeEach(() => {
	animated.length = 0;
	vi.stubGlobal('matchMedia', () => ({ matches: false }));
	Element.prototype.animate = function (frames: Keyframe[]) {
		animated.push(frames);
		return { cancel: () => {}, finished: new Promise<void>(() => {}) } as unknown as Animation;
	} as typeof Element.prototype.animate;
});

afterEach(() => {
	vi.unstubAllGlobals();
	Reflect.deleteProperty(Element.prototype, 'animate');
});

const button = (hasContent: boolean, scope = 'c1') => (
	<ComposerActionButton scope={scope} hasContent={hasContent} size={20} onSend={() => {}} onRecordVoice={() => {}} onRecordVideo={() => {}} sendLabel="Send" />
);

describe('ComposerActionButton motion', () => {
	it('swaps microphone and send while on screen, not at first or for another chat', async () => {
		const { rerender, container } = render(button(false));
		rerender(button(true, 'c2'));
		expect(animated).toHaveLength(0);
		rerender(button(false, 'c2'));
		expect(animated).toHaveLength(2);
		expect(animated[0][0]).toMatchObject({ opacity: 0, scale: '.5', filter: 'blur(2px)' });
		rerender(button(true, 'c2'));
		expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
		await vi.waitFor(() => expect(container.querySelectorAll('svg')).toHaveLength(1));
	});
});
