import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A signed-in user must reach the app without waiting for the server to verify the session: a slow /api/me used to
// keep the "Connecting" screen (and its Retry button) up until the answer or the 6 s init timeout.

vi.mock('./utils/wails', () => ({ isWails: () => false }));
vi.mock('./api/client', () => ({ setApiBaseUrl: vi.fn() }));
vi.mock('./pages/LoginPage', () => ({ default: () => <div>login page</div> }));
vi.mock('./pages/RegisterPage', () => ({ default: () => <div>register page</div> }));
vi.mock('./pages/AppPage', () => ({ default: () => <div>app page</div> }));
vi.mock('./pages/ServerSelectionPage', () => ({ default: () => <div>connect page</div> }));
vi.mock('./pages/NotFoundPage', () => ({ default: () => <div>not found</div> }));
vi.mock('./components/ui/LoadingScreen', () => ({ default: () => <div>loading screen</div> }));
vi.mock('./components/desktop/desktop-titlebar', () => ({ DesktopTitleBar: () => null }));
vi.mock('./domains/desktop/components/update-sync', () => ({ UpdateSync: () => null }));
vi.mock('./domains/security/components/lock-screen', () => ({ LockScreen: () => null }));
vi.mock('./domains/security/hooks/use-auto-lock', () => ({ useAutoLock: () => {} }));
vi.mock('./domains/security/store/lock.store', () => ({
	useLockStore: (sel: (s: unknown) => unknown) => sel({ status: { enabled: false, locked: false } }),
}));
// Loaded in the background after the first render: the test would end, and close its environment, while they still load.
vi.mock('./utils/tab-notify', () => ({ initTabNotifications: () => () => {} }));
vi.mock('./domains/sign-in/components/protect-prompt', () => ({ default: () => null }));
vi.mock('./domains/themes/components/theme-preview-bar', () => ({ ThemePreviewBar: () => null }));
vi.mock('./domains/themes/utils/theme-engine', () => ({ getThemeEngine: () => ({ apply: vi.fn() }) }));
vi.mock('./domains/themes/utils/theme-settings', () => ({ definitionFor: () => ({}) }));

// initAuth shows the cached user at once (as the real one does) and then waits on the server forever.
const initAuth = vi.fn();
vi.mock('./store/store', async () => {
	const { create } = await import('zustand');
	const useAuthStore = create(() => ({ user: null as unknown, isAuthLoading: true, initAuth: () => initAuth() }));
	const useAppStore = create(() => ({ mode: 'light', themeId: 'default', customTheme: null }));
	return { useAuthStore, useAppStore };
});

import App from './App';
import { useAuthStore } from './store/store';

describe('App cold start', () => {
	beforeEach(() => {
		window.history.pushState({}, '', '/');
		useAuthStore.setState({ user: { id: 'u1' }, isAuthLoading: true } as never);
		initAuth.mockImplementation(() => {
			useAuthStore.setState({ isAuthLoading: false } as never);
			return new Promise(() => {}); // /api/me never answers
		});
	});

	it('shows the app while the session check is still pending', async () => {
		render(<App />);
		await waitFor(() => expect(screen.getByText('app page')).toBeTruthy());
		expect(screen.queryByText('loading screen')).toBeNull();
	});
});
