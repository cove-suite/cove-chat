import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ capabilities: [] as string[] }));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({
	useServerCapabilities: () => ({ capabilities: h.capabilities, isLoaded: true, supports: (name: string) => h.capabilities.includes(name) }),
}));
vi.mock('@/domains/voice/room/lazy', () => ({ ROOM_ID: 'server-room', Room: () => <div>room-row</div> }));
vi.mock('./sidebar-header', () => ({ SidebarHeader: () => null }));
vi.mock('./sidebar-actions', () => ({ SidebarActions: () => null }));
vi.mock('./conversation-search-dialog', () => ({ ConversationSearchDialog: () => null }));
vi.mock('./join-with-link-dialog', () => ({ JoinWithLinkDialog: () => null }));
vi.mock('@/domains/users/components/sidebar-user-footer', () => ({ SidebarUserFooter: () => null }));
vi.mock('@/domains/desktop/components/update-entry', () => ({ UpdateEntry: () => null }));
vi.mock('@/domains/sos/hooks/use-safety', () => ({ useSosSupported: () => false }));

import LeftSidebar from './left-sidebar';

window.matchMedia = (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as never;

const show = () =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<LeftSidebar />
		</QueryClientProvider>,
	);

describe('open room entry in the chat list', () => {
	it('is there on a server that has the room', async () => {
		h.capabilities = ['server_room'];
		show();
		expect(await screen.findByText('room-row')).toBeTruthy();
	});

	it('is not there otherwise', () => {
		h.capabilities = [];
		show();
		expect(screen.queryByText('room-row')).toBeNull();
	});
});
