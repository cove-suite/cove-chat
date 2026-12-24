import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import { useAuthStore } from '@/store/store';
import { useAppStore } from '@/store/app.slice';
import type { AuthUser } from '@/types/api';
import { buildCoveTheme } from '@/domains/themes/utils/covetheme';
import { BUILTIN_THEMES } from '@/domains/themes/data/builtin-themes';
import type { PluginInspect, PluginItem } from '../api/plugins.api';
import { toastPluginOwned } from '../owned';
import { usePluginsNav } from '../nav';
import { PluginsPanel } from './plugins-panel';
import { ServerThemes } from './server-themes';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/api/client')>()),
	// Like the real client: its interceptor hands out the body, not the axios response.
	apiClient: Object.fromEntries(
		Object.entries(http).map(([k, f]) => [k, async (...args: unknown[]) => ((await (f as (...a: unknown[]) => Promise<{ data: unknown }>)(...args)) ?? { data: undefined }).data]),
	),
	request: (p: Promise<unknown>) => p,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({ useServerCapabilities: () => ({ supports: () => true }) }));
const store = vi.hoisted(() => ({ rows: new Map<string, unknown>() }));
vi.mock('@/domains/themes/api/dexie-theme-store', () => ({
	dexieThemeStore: {
		list: async () => [...store.rows.values()],
		get: async (id: string) => store.rows.get(id),
		put: async (row: { id: string }) => void store.rows.set(row.id, row),
		delete: async (id: string) => void store.rows.delete(id),
	},
}));

const item = (over: Partial<PluginItem> = {}): PluginItem => ({
	id: 'dev.harbor',
	source: 'plugin',
	name: 'Harbor',
	version: '1.2.0',
	author: 'Harbor School',
	signed: true,
	verified: true,
	enabled: true,
	parts: { bot: false, themes: 1, stickers: 1, emoji: 0 },
	update_available: false,
	needs_password: false,
	...over,
});

const inspected = (over: Partial<PluginInspect> = {}): PluginInspect => ({
	sha256: 'abc',
	id: 'dev.harbor',
	name: 'Harbor',
	version: '1.2.0',
	description: '',
	author: 'Harbor School',
	signed: false,
	verified: false,
	signature_present: false,
	contents: { bot: null, themes: [{ id: 'dusk' }], stickers: [{ id: 'hello', items: 24 }], emoji: ['wave'] },
	permissions: { events: [], actions: [], network_allow: [], storage_kb: 0 },
	settings: [],
	conflicts: [],
	needs_password: false,
	...over,
});

let items: PluginItem[] = [];
let canInstall = true;
let themes: { id: string; sha256: string; name: Record<string, string>; size: number }[] = [];

const theme = { ...BUILTIN_THEMES[0], id: 'dusk', name: { en: 'Dusk' } };
const themeBytes = buildCoveTheme(theme, {});

beforeEach(() => {
	items = [];
	canInstall = true;
	themes = [];
	store.rows.clear();
	toast.success.mockReset();
	toast.error.mockReset();
	usePluginsNav.setState({ target: null });
	useAuthStore.setState({ user: { id: 'u1', username: 'owner', server_role: 'owner' } as AuthUser });
	http.get.mockReset().mockImplementation(async (url: string) => {
		if (url === '/api/admin/plugins') return { data: { can_install: canInstall, items } };
		if (url === '/api/admin/bot-packages')
			return { data: { policy: { enabled: true, can_install: canInstall, max_package_mb: 8 }, items: [] } };
		if (url === '/api/admin/packs') return { data: { items: [{ id: 'p1', plugin_id: 'dev.harbor', item_count: 24 }] } };
		if (url === '/api/themes') return { data: { items: themes } };
		if (url.startsWith('/api/themes/')) return { data: themeBytes.slice().buffer };
		return { data: { items: [] } };
	});
	http.post.mockReset().mockResolvedValue({ data: item() });
	http.patch.mockReset().mockResolvedValue({ data: item() });
});

const show = (node: React.ReactNode) =>
	render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

const file = (name = 'harbor.coveplugin') => new File(['x'], name);
const pick = (f: File) => fireEvent.change(screen.getByTestId('plugin-input'), { target: { files: [f] } });
const approval = () => JSON.parse((http.post.mock.calls.at(-1)?.[1] as FormData).get('approval') as string);

describe('PluginsPanel', () => {
	it('inspects a file, shows what it brings and adds it', async () => {
		show(<PluginsPanel />);
		fireEvent.click(await screen.findByRole('button', { name: 'Add a plugin' }));
		http.post.mockResolvedValueOnce({ data: inspected() });
		pick(file());

		expect(await screen.findByText('1 theme')).toBeTruthy();
		expect(screen.getByText('24 stickers and 1 emoji')).toBeTruthy();
		expect(screen.getByText('Not signed. Only add it if you trust where it came from.')).toBeTruthy();
		expect(http.post.mock.calls[0][0]).toBe('/api/admin/plugins/inspect');

		fireEvent.click(screen.getByRole('button', { name: 'Add plugin' }));
		await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));
		expect(http.post.mock.calls[1][0]).toBe('/api/admin/plugins');
		expect(approval()).toMatchObject({ sha256: 'abc', permissions: inspected().permissions });
		await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Harbor was added.'));
	});

	it('asks for the password when the plugin has code', async () => {
		show(<PluginsPanel />);
		fireEvent.click(await screen.findByRole('button', { name: 'Add a plugin' }));
		const permissions = { events: ['commands'], actions: ['send_message'], network_allow: ['api.harbor.example'], storage_kb: 0 };
		http.post.mockResolvedValueOnce({ data: inspected({ needs_password: true, permissions, contents: { ...inspected().contents, bot: { has_code: true, name: 'h' } } }) });
		pick(file());

		expect(await screen.findByText('A bot that runs code')).toBeTruthy();
		expect(screen.getByText('Contact api.harbor.example')).toBeTruthy();
		const add = screen.getByRole('button', { name: 'Add plugin' }) as HTMLButtonElement;
		expect(add.disabled).toBe(true);
		fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'secret-pw' } });
		fireEvent.click(add);
		await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));
		expect(approval()).toMatchObject({ password: 'secret-pw', permissions });
	});

	it('updates from a file and shows what the new version newly asks for', async () => {
		items = [item({ parts: { bot: true, themes: 0, stickers: 0, emoji: 0 } })];
		show(<PluginsPanel />);
		fireEvent.pointerDown(await screen.findByRole('button', { name: 'More for Harbor' }), { button: 0, ctrlKey: false });
		fireEvent.click(await screen.findByRole('menuitem', { name: 'Check for an update' }));
		const permissions = { events: ['commands', 'messages'], actions: [], network_allow: [], storage_kb: 0 };
		http.post.mockResolvedValueOnce({
			data: inspected({
				version: '1.3.0',
				permissions,
				contents: { bot: { has_code: false, name: 'h' }, themes: [], stickers: [], emoji: [] },
				existing: { version: '1.2.0', is_update: true, same_version: false, new_settings: [], permission_diff: { events: ['messages'], actions: [], network_allow: [], storage_kb: 0 } },
			}),
		});
		pick(file());

		expect(await screen.findByText('This version asks for more than before. Updating accepts it.')).toBeTruthy();
		expect(within(screen.getByText('Read every message in its chats').closest('li')!).getByText('New')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Update plugin' }));
		await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));
		expect(http.post.mock.calls[1][0]).toBe('/api/admin/plugins/dev.harbor/update');
		expect(approval().permissions).toEqual(permissions);
	});

	it('does not add a plugin whose name is taken', async () => {
		show(<PluginsPanel />);
		fireEvent.click(await screen.findByRole('button', { name: 'Add a plugin' }));
		http.post.mockResolvedValueOnce({ data: inspected({ conflicts: [{ kind: 'emoji', name: 'wave' }] }) });
		pick(file());

		expect(await screen.findByText('There is already an emoji named :wave:.')).toBeTruthy();
		expect((screen.getByRole('button', { name: 'Add plugin' }) as HTMLButtonElement).disabled).toBe(true);
	});

	it('says which name a refused install collided with', async () => {
		show(<PluginsPanel />);
		fireEvent.click(await screen.findByRole('button', { name: 'Add a plugin' }));
		http.post.mockResolvedValueOnce({ data: inspected() });
		pick(file());
		await screen.findByText('1 theme');
		http.post.mockRejectedValueOnce(Object.assign(new Error('plugins.errors.conflict'), { data: { details: { kind: 'theme', name: 'dusk' } } }));
		fireEvent.click(screen.getByRole('button', { name: 'Add plugin' }));
		expect(await screen.findByText('Something on this server already uses the name dusk.')).toBeTruthy();
	});

	it('lets a moderator see the list and only switch off', async () => {
		canInstall = false;
		useAuthStore.setState({ user: { id: 'u2', username: 'mod', server_role: 'moderator' } as AuthUser });
		items = [item(), item({ id: 'dev.off', name: 'Off', enabled: false })];
		show(<PluginsPanel />);

		expect(await screen.findByText('Theme and 24 stickers. Version 1.2.0')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Add a plugin' })).toBeNull();
		expect(screen.queryByRole('button', { name: /^More for/ })).toBeNull();
		expect((screen.getByRole('switch', { name: 'Turn Off on or off' }) as HTMLButtonElement).disabled).toBe(true);
		fireEvent.click(screen.getByRole('switch', { name: 'Turn Harbor on or off' }));
		await waitFor(() => expect(http.patch).toHaveBeenCalledWith('/api/admin/plugins/dev.harbor', { enabled: false, password: undefined }));
	});
});

describe('a change to something a plugin owns', () => {
	it('is explained with a way to the plugin', async () => {
		const err = Object.assign(new Error('plugins.errors.owned'), { data: { details: { plugin_id: 'dev.harbor' } } });
		expect(toastPluginOwned(new Error('other'))).toBe(false);
		expect(toastPluginOwned(err)).toBe(true);
		await waitFor(() => expect(toast.error).toHaveBeenCalled());
		const [message, options] = toast.error.mock.calls[0];
		expect(message).toBe('This belongs to a plugin. Change it in Admin, under Plugins.');
		options.action.onClick();
		expect(usePluginsNav.getState().target).toEqual({ id: 'dev.harbor' });
	});
});

describe('server themes', () => {
	it('are offered but not applied until picked', async () => {
		themes = [{ id: 'dusk', sha256: 'aa', name: { en: 'Dusk' }, size: themeBytes.length }];
		const selectTheme = vi.fn();
		const before = useAppStore.getState().themeId;
		show(<ServerThemes mode="dark" selectedId={before} onSelect={selectTheme} />);

		const card = await screen.findByRole('button', { name: /Dusk/ });
		expect(screen.getByText('From this server')).toBeTruthy();
		expect(selectTheme).not.toHaveBeenCalled();
		expect(store.rows.size).toBe(0);
		fireEvent.click(card);
		await waitFor(() => expect(selectTheme).toHaveBeenCalledWith(expect.objectContaining({ id: 'dusk' })));
		expect(store.rows.has('dusk')).toBe(true);
	});
});
