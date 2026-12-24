import { IconBot, IconPalette, IconShapes, IconSticker } from '@cove-suite/icons';

import { cn } from '@/lib/utils';

export type PluginKind = 'plugin' | 'bot' | 'theme' | 'stickers';

const KINDS = {
	plugin: { Icon: IconShapes, colour: 'bg-primary text-primary-foreground' },
	bot: { Icon: IconBot, colour: 'bg-[var(--tile-bot)] text-white' },
	theme: { Icon: IconPalette, colour: 'bg-[var(--tile-theme)] text-white' },
	stickers: { Icon: IconSticker, colour: 'bg-[var(--tile-stickers)] text-white' },
};

/** The square that says what an entry is. */
export function PluginIcon({ kind, large }: { kind: PluginKind; large?: boolean }) {
	const { Icon, colour } = KINDS[kind];
	return (
		<span aria-hidden data-kind={kind} className={cn('flex shrink-0 items-center justify-center rounded-lg', large ? 'h-11 w-11' : 'h-10 w-10', colour)}>
			<Icon size={large ? 22 : 20} />
		</span>
	);
}
