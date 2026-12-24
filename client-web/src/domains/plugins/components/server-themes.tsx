import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { dexieThemeStore } from '@/domains/themes/api/dexie-theme-store';
import { installThemeFromBytes } from '@/domains/themes/api/theme-library';
import { ThemeCard } from '@/domains/themes/components/theme-card';
import type { ThemeDefinition, ThemeMode } from '@/domains/themes/types/themes.types';
import { parseCoveTheme } from '@/domains/themes/utils/covetheme';
import { pluginKeys, serverThemeFile, serverThemes, type ServerTheme } from '../api/plugins.api';
import '../strings/register';

interface Props {
	mode: ThemeMode;
	selectedId: string;
	onSelect: (theme: ThemeDefinition) => void;
}

/**
 * The themes this server's plugins added, next to the person's own. None is applied until it is picked; picking one
 * installs it on this device like an imported file, with the same checks.
 */
export function ServerThemes(props: Props) {
	const { supports } = useServerCapabilities();
	return supports('plugins') ? <List {...props} /> : null;
}

function List({ mode, selectedId, onSelect }: Props) {
	const { t } = useTranslation();
	const themes = useQuery({ queryKey: pluginKeys.themes(), queryFn: serverThemes });
	const items = themes.data?.items ?? [];
	if (items.length === 0) return null;
	return (
		<div>
			<h4 className="mb-2 text-xs font-semibold text-muted-foreground">{t('plugins.server_themes')}</h4>
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
				{items.map((theme) => (
					<Item key={`${theme.id}:${theme.sha256}`} theme={theme} mode={mode} selectedId={selectedId} onSelect={onSelect} />
				))}
			</div>
		</div>
	);
}

function Item({ theme, mode, selectedId, onSelect }: Props & { theme: ServerTheme }) {
	const { t } = useTranslation();
	// The digest names the content, so one download is enough.
	const file = useQuery({ queryKey: pluginKeys.theme(theme.sha256), queryFn: () => serverThemeFile(theme), staleTime: Infinity });
	const parsed = file.data ? parseCoveTheme(file.data) : null;
	// A file the theme checks refuse is not offered.
	if (!file.data || !parsed?.ok) return null;
	const bytes = file.data;

	const use = async () => {
		try {
			const result = await installThemeFromBytes(bytes, dexieThemeStore);
			if (result.ok) onSelect(result.theme);
			else toast.error(t('plugins.theme_failed'));
		} catch {
			toast.error(t('plugins.theme_failed'));
		}
	};

	return <ThemeCard theme={parsed.theme} mode={mode} selected={selectedId === parsed.theme.id} onSelect={() => void use()} />;
}
