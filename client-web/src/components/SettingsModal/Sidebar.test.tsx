import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '@/store/store';
import type { AuthUser } from '@/types/api';

vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
vi.mock('@/domains/bots/hooks/use-bots', () => ({ useBotsSupported: () => true }));
vi.mock('@/domains/sign-in/hooks/use-two-factor-supported', () => ({ useTwoFactorSupported: () => false }));
const sos = vi.hoisted(() => ({ supported: false, pending: 0 }));
vi.mock('@/domains/sos/hooks/use-safety', () => ({ useSosSupported: () => sos.supported, usePendingSafetyRequests: () => sos.pending }));

import { Sidebar } from './Sidebar';

const show = (server_role?: string) => {
	useAuthStore.setState({ user: { id: 'u', username: 'u', server_role } as AuthUser, incomingRequests: [] });
	render(<Sidebar activeTab="account" setActiveTab={() => {}} />);
};

describe('Settings sidebar admin entry', () => {
	for (const role of ['owner', 'admin', 'moderator']) {
		it(`shows the admin panel to a ${role}`, () => {
			show(role);
			expect(screen.getByText('admin.title')).toBeInTheDocument();
		});
	}

	for (const role of [undefined, '', 'superuser']) {
		it(`hides it for ${JSON.stringify(role)}`, () => {
			show(role);
			expect(screen.queryByText('admin.title')).not.toBeInTheDocument();
		});
	}
});

describe('Settings sidebar Safety entry', () => {
	it('is hidden while the server has SOS off', () => {
		sos.supported = false;
		show();
		expect(screen.queryByText('settings.safety')).not.toBeInTheDocument();
	});

	it('is shown with the number of requests waiting for an answer', () => {
		sos.supported = true;
		sos.pending = 2;
		show();
		expect(screen.getByText('settings.safety')).toBeInTheDocument();
		expect(screen.getByText('2')).toBeInTheDocument();
		sos.supported = false;
		sos.pending = 0;
	});
});

describe('Settings sidebar Formatting entry', () => {
	it('comes right after Emoji and stickers', () => {
		show();
		const labels = screen.getAllByRole('button').map((b) => b.textContent);
		expect(labels.indexOf('settings.formatting')).toBe(labels.indexOf('emoji.settings.tab') + 1);
	});
});
