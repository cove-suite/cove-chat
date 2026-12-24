import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconLoader } from '@cove-suite/icons';

import { Avatar } from '@/components/Avatar';
import { Button, EmptyState } from '@cove-suite/ui';
import { useChatSearchDates } from '@/hooks/useChatSearchDates';
import { snippetAround } from '@/lib/search-snippet';
import { plainPreview } from '@/utils/plain-preview';
import type { IndexedMessage } from '@/lib/history-index';
import { cn } from '@/lib/utils';
import type { Channel } from '@/types/api';
import { NoMatchArt, SearchStartArt } from '@/components/doodles';

const PAGE = 100;
const NO_NAMES: Record<string, string> = {};

interface Props {
	channel: Channel;
	/** The matches, newest first (from `useChatSearch`). */
	results: IndexedMessage[];
	/** The typed text, highlighted in each snippet. */
	query: string;
	/** Something is typed or picked; before that the panel only hints. */
	active: boolean;
	scanning: boolean;
	complete: boolean;
	failed: boolean;
	onScanMore: () => void;
	/** The row of the match the user is on. */
	currentId?: string | null;
	onJump: (messageId: string) => void;
}

/**
 * The list of in-chat search results over the chat: compact rows with the sender's avatar and name, the date and a
 * snippet with the match highlighted. Picking a row scrolls the chat to that message, even when it is older than what
 * the chat has loaded. Search itself runs on this device because messages are end-to-end encrypted.
 */
export function ChatSearchPanel({ channel, results, query, active, scanning, complete, failed, onScanMore, currentId, onJump }: Props) {
	const { t } = useTranslation();
	const dates = useChatSearchDates();
	const [limit, setLimit] = useState(PAGE);
	const names = channel.member_names ?? NO_NAMES;
	const avatars = channel.member_avatars;

	return (
		<div className="absolute inset-0 z-30 flex min-h-0 flex-col bg-background" data-testid="chat-search-panel">
			<div className="min-h-0 flex-1 overflow-y-auto">
				{!active && <EmptyState illustration={SearchStartArt} title={t('chat_search.start')} description={t('chat_search.hint')} className="min-h-full" />}
				{active && scanning && results.length === 0 && <SkeletonRows label={t('chat_search.scanning')} />}
				{active && !scanning && results.length === 0 && <EmptyState illustration={NoMatchArt} title={t('chat_search.no_results')} description={t('chat_search.no_results_hint')} className="min-h-full" />}
				{results.length > 0 && (
					<ul className="flex flex-col gap-0.5 p-2">
						{results.slice(0, limit).map((m) => {
							const name = names[m.sender_id] || m.sender_id;
							const text = plainPreview(m.text);
							const snippet = text ? snippetAround(text, query) : null;
							return (
								<li key={m.id}>
									<button
										type="button"
										onClick={() => onJump(m.id)}
										aria-current={currentId === m.id ? 'true' : undefined}
										className={cn(
											'flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-[10px] px-2.5 py-[9px] text-start transition-colors duration-[120ms] hover:bg-hover active:!transform-none focus-visible:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60',
											currentId === m.id && 'bg-hover',
										)}
									>
										<Avatar userId={m.sender_id} avatarId={avatars?.[m.sender_id]} size={36} className="shrink-0" />
										<span className="flex min-w-0 flex-1 flex-col">
											<span className="flex items-baseline gap-2">
												<span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{name}</span>
												<span className="shrink-0 text-xs text-muted-foreground">
													<bdi>{dates.row(m.sent_at)}</bdi>
												</span>
											</span>
											<span className="truncate text-sm text-muted-foreground">
												{snippet ? (
													<bdi>
														{snippet.before}
														{snippet.match && <mark className="rounded-[3px] bg-message-own px-0.5 text-message-own-foreground dark:bg-primary dark:text-primary-foreground">{snippet.match}</mark>}
														{snippet.after}
													</bdi>
												) : (
													t(`chat_search.has_${m.kinds[0] ?? 'file'}`)
												)}
											</span>
										</span>
									</button>
								</li>
							);
						})}
					</ul>
				)}
				{results.length > limit && (
					<Button type="button" variant="ghost" size="sm" className="mx-3 mb-2" onClick={() => setLimit((n) => n + PAGE)}>
						{t('common.load_more')}
					</Button>
				)}
				{active && scanning && results.length > 0 && (
					<p className="flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground" aria-live="polite">
						<IconLoader className="h-3 w-3 animate-spin" aria-hidden />
						{t('chat_search.scanning')}
					</p>
				)}
				{active && !scanning && !complete && !failed && (
					<Button type="button" variant="ghost" size="sm" className="mx-3 mb-2" onClick={onScanMore}>
						{t('chat_search.scan_older')}
					</Button>
				)}
			</div>
		</div>
	);
}

function SkeletonRows({ label }: { label: string }) {
	return (
		<ul className="flex flex-col gap-0.5 p-2" aria-busy="true" aria-label={label} data-testid="chat-search-loading">
			{[0, 1, 2, 3].map((i) => (
				<li key={i} className="flex items-center gap-3 px-2.5 py-[9px]">
					<span className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-secondary" />
					<span className="flex flex-1 flex-col gap-1.5">
						<span className="h-3 w-1/3 animate-pulse rounded bg-secondary" />
						<span className="h-3 w-3/4 animate-pulse rounded bg-secondary" />
					</span>
				</li>
			))}
		</ul>
	);
}
