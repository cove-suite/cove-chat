/** Plugins and server themes, as `backend/internal/api/plugins.go` answers them (docs/plugins.md). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiClient, request } from '@/api/client';
import type { BotPackageSetting, BotPermissions, PermissionDiff } from '@/domains/admin/types/bot-packages.types';
import type { MarketplaceConfig } from '@/domains/admin/types/marketplace.types';

export interface PluginItem {
	id: string;
	source: 'plugin' | 'package' | 'marketplace' | 'manual';
	name: string;
	version: string;
	author: string;
	signed: boolean;
	verified: boolean;
	enabled: boolean;
	/** `stickers` counts packs, not stickers. */
	parts: { bot: boolean; themes: number; stickers: number; emoji: number };
	update_available: boolean;
	needs_password: boolean;
}

export interface PluginList {
	can_install: boolean;
	items: PluginItem[];
}

export interface PluginConflict {
	kind: 'plugin' | 'theme' | 'emoji' | 'bot';
	name: string;
}

export interface PluginInspect {
	sha256: string;
	id: string;
	name: string;
	version: string;
	description: string;
	author: string;
	signed: boolean;
	verified: boolean;
	signature_present: boolean;
	contents: {
		bot: { has_code: boolean; name: string } | null;
		themes: { id: string }[];
		stickers: { id: string; items: number }[];
		emoji: string[];
	};
	permissions: BotPermissions;
	settings: BotPackageSetting[];
	conflicts: PluginConflict[];
	needs_password: boolean;
	blocked?: 'uploads_disabled' | 'code_disabled' | 'limit_reached';
	existing?: {
		version: string;
		is_update: boolean;
		same_version: boolean;
		permission_diff: PermissionDiff;
		new_settings: string[];
	};
}

export interface PluginApproval {
	sha256: string;
	permissions: BotPermissions;
	settings?: MarketplaceConfig;
	password?: string;
}

export interface ServerTheme {
	id: string;
	sha256: string;
	name: Record<string, string>;
	size: number;
}

const enc = encodeURIComponent;

export const pluginKeys = {
	all: ['plugins'] as const,
	list: () => ['plugins', 'list'] as const,
	themes: () => ['plugins', 'themes'] as const,
	theme: (sha256: string) => ['plugins', 'theme', sha256] as const,
};

function form(file: File, approval?: PluginApproval): FormData {
	const data = new FormData();
	data.append('file', file, file.name || 'plugin.coveplugin');
	if (approval) data.append('approval', JSON.stringify(approval));
	return data;
}
const multipart = { headers: { 'Content-Type': 'multipart/form-data' } };

export const pluginList = () => request<PluginList>(apiClient.get('/api/admin/plugins'));
export const pluginInspect = (file: File) => request<PluginInspect>(apiClient.post('/api/admin/plugins/inspect', form(file), multipart));
export const pluginInstall = (file: File, approval: PluginApproval) =>
	request<PluginItem>(apiClient.post('/api/admin/plugins', form(file, approval), multipart));
export const pluginUpdate = (id: string, file: File, approval: PluginApproval) =>
	request<PluginItem>(apiClient.post(`/api/admin/plugins/${enc(id)}/update`, form(file, approval), multipart));
export const pluginSwitch = (id: string, enabled: boolean, password?: string) =>
	request<PluginItem>(apiClient.patch(`/api/admin/plugins/${enc(id)}`, { enabled, password }));
export const pluginRemove = (id: string) => request<{ status: string }>(apiClient.delete(`/api/admin/plugins/${enc(id)}`));

export const serverThemes = () => request<{ items: ServerTheme[] }>(apiClient.get('/api/themes'));
export const serverThemeFile = async (theme: Pick<ServerTheme, 'id' | 'sha256'>): Promise<Uint8Array> => {
	const file: unknown = await apiClient.get(`/api/themes/${enc(theme.id)}/${enc(theme.sha256)}`, { responseType: 'arraybuffer' });
	return new Uint8Array(file as ArrayBuffer);
};

export const usePlugins = () => useQuery({ queryKey: pluginKeys.list(), queryFn: pluginList });

/** A plugin brings bots, packs, emoji and themes, so a change refreshes all of those (every cached list). */
export function usePluginChange<V, R>(fn: (v: V) => Promise<R>) {
	const qc = useQueryClient();
	return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries() });
}
