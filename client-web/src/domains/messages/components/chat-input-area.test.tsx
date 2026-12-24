import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import { composerButtonClass } from '@/components/composer-button';
import { useAuthStore } from '@/store/store';
import type { AuthUser, Channel } from '@/types/api';
import { WhisperComposer } from '@/domains/whisper/components/whisper-composer';
import { ChatInputArea } from './chat-input-area';

const withClient = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

const channel = { id: 'c1', name: 'general', members: ['u'], member_names: {} } as unknown as Channel;

describe('message box buttons', () => {
	beforeAll(() => {
		window.matchMedia = vi.fn((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
	});

	it('has no formatting button, and nothing in the row grows or moves', () => {
		useAuthStore.setState({ user: { id: 'u', username: 'u' } as AuthUser });
		render(<ChatInputArea channel={channel} channelKey={new Uint8Array(32)} messages={[]} />, { wrapper: withClient });
		expect(screen.queryByRole('button', { name: 'Formatting' })).toBeNull();
		const bar = screen.getByTestId('composer-bar');
		const buttons = [...bar.querySelectorAll('button')];
		expect(buttons.length).toBeGreaterThanOrEqual(3);
		for (const button of buttons) {
			expect(button.className).toContain('h-8');
			expect(button.className).toContain('hover:bg-hover');
		}
		expect(bar.innerHTML).not.toMatch(/scale-1|transition-transform|transition-all/);
		expect(composerButtonClass).not.toContain('scale');
	});

	it('uses the same buttons in the Whisper message box', () => {
		const { container } = render(
			<WhisperComposer channelId="c1" peerUsername="p" isMobile={false} isClosed={false} hasSessionKey queuedFiles={[]} onQueueFiles={() => {}} onRemoveQueued={() => {}} onFilesSent={() => {}} />,
			{ wrapper: withClient },
		);
		const buttons = [...container.querySelectorAll('button')];
		expect(buttons.length).toBe(3);
		for (const button of buttons) expect(button.className).toContain('h-8');
		expect(container.innerHTML).not.toMatch(/scale-1|transition-transform|transition-all/);
	});
});
