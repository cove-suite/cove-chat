import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Popover, PopoverContent } from '@cove-suite/ui';
import { IconMore } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';

import { Emoji } from '@/domains/emoji/components/emoji';
import type { QuickBar } from '../store/quick-bar.store';
import { QUICK_REACTIONS } from '../utils/reactions';

interface QuickReactionBarProps {
	bar: QuickBar;
	/** The emoji I already reacted with, drawn selected. */
	current?: string;
	onPick: (emoji: string) => void;
	/** Opens the full message menu at the point of the click. */
	onMore: () => void;
	onClose: () => void;
}

/**
 * The six quick reactions and "more", opened where a message was clicked: above the pointer, below it when there is no
 * room, always inside the message feed. It never takes focus, so the composer keeps its caret and draft. Keyboard users
 * reach the same reactions through the message's "more" button.
 */
export function QuickReactionBar({ bar, current, onPick, onMore, onClose }: QuickReactionBarProps) {
	const { t } = useTranslation();
	const { x, y, feed } = bar;

	useEffect(() => {
		const onScroll = (e: Event) => {
			const target = e.target as Node;
			if (!feed || target.contains(feed)) onClose();
		};
		window.addEventListener('scroll', onScroll, true);
		window.addEventListener('resize', onClose);
		return () => {
			window.removeEventListener('scroll', onScroll, true);
			window.removeEventListener('resize', onClose);
		};
	}, [feed, onClose]);

	return (
		<Popover open onOpenChange={(open) => !open && onClose()}>
			{/* In the body, because `fixed` inside a transformed feed row would be measured from the row. */}
			{createPortal(
				<PopoverPrimitive.Anchor asChild>
					<span aria-hidden className="pointer-events-none fixed h-px w-px" style={{ left: x, top: y }} />
				</PopoverPrimitive.Anchor>,
				document.body,
			)}
			<PopoverContent
				role="toolbar"
				aria-label={t('chat.menu.quick_reactions')}
				data-testid="quick-reaction-bar"
				data-no-swipe
				side="top"
				align="center"
				sideOffset={8}
				collisionPadding={8}
				collisionBoundary={feed ?? undefined}
				className="flex w-auto items-center gap-0.5 rounded-full border-border/60 bg-background/95 p-1 motion-reduce:!animate-none"
				onClick={(e) => e.stopPropagation()}
				// A press on the bar must not move focus away from the composer.
				onMouseDown={(e) => e.preventDefault()}
				onOpenAutoFocus={(e) => e.preventDefault()}
				onCloseAutoFocus={(e) => e.preventDefault()}
				onFocusOutside={(e) => e.preventDefault()}
			>
				{QUICK_REACTIONS.map((emoji) => {
					const mine = current === emoji;
					return (
						<button
							key={emoji}
							type="button"
							aria-label={t('chat.menu.react_with', { emoji })}
							title={t('chat.menu.react_with', { emoji })}
							aria-current={mine ? 'true' : undefined}
							data-mine={mine ? 'true' : undefined}
							onClick={() => onPick(emoji)}
							className={`flex h-7 w-7 items-center justify-center rounded-full p-0 transition-transform hover:scale-110 focus-visible:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none ${
								mine ? 'bg-primary/20 ring-1 ring-primary/40' : 'hover:bg-accent'
							}`}
						>
							<Emoji char={emoji} size={18} />
						</button>
					);
				})}
				<button
					type="button"
					aria-haspopup="menu"
					aria-label={t('chat.menu.more')}
					title={t('chat.menu.more')}
					onClick={onMore}
					className="flex h-7 w-7 items-center justify-center rounded-full p-0 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<IconMore size={14} aria-hidden />
				</button>
			</PopoverContent>
		</Popover>
	);
}
