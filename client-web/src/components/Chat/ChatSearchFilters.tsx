import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { IconChevronDown, IconSliders } from '@cove-suite/icons';

import { DatePicker } from '@/components/date-picker';
import { Popover, PopoverContent, PopoverTrigger, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cove-suite/ui';
import { useChatSearchDates } from '@/hooks/useChatSearchDates';
import { useElementSize } from '@/hooks/use-element-size';
import { NO_FILTERS, type SearchFilters } from '@/lib/history-filter';
import { cn } from '@/lib/utils';
import type { Channel } from '@/types/api';

/** Below this width the sender and date buttons fold into one button, so the tabs keep their room. */
const COMPACT_BELOW_WIDTH = 560;
const NO_NAMES: Record<string, string> = {};
// Radix Select has no empty-string item value, so "anyone" gets a sentinel.
const ANY_SENDER = '__any__';

const TABS = [
	{ has: '', label: 'chat_search.tab_all' },
	{ has: 'media', label: 'chat_search.tab_media' },
	{ has: 'link', label: 'chat_search.tab_links' },
	{ has: 'file', label: 'chat_search.tab_files' },
	{ has: 'voice', label: 'chat_search.tab_voice' },
] as const;

const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60';
const QUIET_BUTTON = `flex h-full min-w-0 max-w-44 shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-[6px] px-1 text-sm transition-colors duration-[120ms] hover:text-foreground active:!transform-none ${FOCUS_RING}`;

interface Props {
	channel: Channel;
	filters: SearchFilters;
	onFiltersChange: (next: SearchFilters) => void;
}

/**
 * The filter row under the in-chat search: text tabs for the kind of message, then the sender and the date range.
 * In a narrow chat column the last two fold into one button that opens a popover with both.
 */
export function ChatSearchFilters({ channel, filters, onFiltersChange }: Props) {
	const { t } = useTranslation();
	const dates = useChatSearchDates();
	const [rowRef, { width }] = useElementSize<HTMLDivElement>();
	const compact = width > 0 && width < COMPACT_BELOW_WIDTH;
	const set = (patch: Partial<SearchFilters>) => onFiltersChange({ ...filters, ...patch });
	const range = dates.range(filters.from, filters.to);
	const count = [filters.senderId, filters.from, filters.to].filter(Boolean).length;

	const dateFields = (
		<div className="grid grid-cols-2 gap-2">
			<label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
				{t('chat_search.from')}
				<DatePicker value={filters.from} max={filters.to || undefined} onChange={(from) => set({ from })} aria-label={t('chat_search.from')} className="w-full" />
			</label>
			<label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
				{t('chat_search.to')}
				<DatePicker value={filters.to} min={filters.from || undefined} onChange={(to) => set({ to })} aria-label={t('chat_search.to')} className="w-full" />
			</label>
		</div>
	);
	const clearButton = (label: string, next: SearchFilters) => (
		<button
			type="button"
			onClick={() => onFiltersChange(next)}
			className={cn('cursor-pointer self-start rounded-md px-1 text-xs font-medium text-link hover:underline', FOCUS_RING)}
		>
			{label}
		</button>
	);
	const popoverClass = 'flex w-[min(20rem,calc(100vw-1.5rem))] flex-col gap-3 rounded-xl p-3';

	return (
		<div
			ref={rowRef}
			className="relative z-10 flex h-10 shrink-0 items-stretch gap-5 border-b border-border bg-background pe-3 ps-4 animate-in fade-in duration-150 motion-reduce:animate-none"
			data-testid="chat-search-filter-row"
		>
			<div className="scrollbar-none flex min-w-0 flex-1 items-stretch gap-5 overflow-x-auto" role="group" aria-label={t('chat_search.has')}>
				{TABS.map((tab) => (
					<button
						key={tab.has}
						type="button"
						aria-pressed={filters.has === tab.has}
						// Keeps the focus in the search field, so Enter and the arrows still step through the matches.
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => set({ has: tab.has })}
						className={cn(
							'shrink-0 cursor-pointer whitespace-nowrap border-y-2 border-transparent text-sm font-medium transition-colors duration-[120ms] hover:text-foreground active:!transform-none',
							FOCUS_RING,
							filters.has === tab.has ? 'border-b-link text-foreground' : 'text-muted-foreground',
						)}
					>
						{t(tab.label)}
					</button>
				))}
			</div>
			{compact ? (
				<Popover>
					<PopoverTrigger asChild>
						<button
							type="button"
							aria-label={t('chat_search.filters')}
							title={t('chat_search.filters')}
							data-testid="chat-search-filters-button"
							onMouseDown={(e) => e.preventDefault()}
							className={cn(
								'relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center self-center rounded-[8px] transition-colors duration-[120ms] hover:bg-hover hover:text-foreground active:!transform-none data-[state=open]:bg-hover',
								FOCUS_RING,
								count > 0 ? 'text-foreground' : 'text-muted-foreground',
							)}
						>
							<IconSliders className="h-5 w-5" aria-hidden />
							{count > 0 && (
								<span className="absolute end-0 top-0 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-bold leading-none text-primary-foreground">
									{count}
								</span>
							)}
						</button>
					</PopoverTrigger>
					<PopoverContent align="end" onOpenAutoFocus={(e) => e.preventDefault()} className={popoverClass} data-testid="chat-search-filters">
						<label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
							{t('chat_search.sender')}
							<SenderSelect channel={channel} value={filters.senderId} onChange={(senderId) => set({ senderId })} className="h-9 px-2.5 text-sm text-foreground" />
						</label>
						{dateFields}
						{count > 0 && clearButton(t('chat_search.clear'), { ...NO_FILTERS, query: filters.query })}
					</PopoverContent>
				</Popover>
			) : (
				<>
					<SenderSelect
						channel={channel}
						value={filters.senderId}
						onChange={(senderId) => set({ senderId })}
						className={cn(
							QUIET_BUTTON,
							'h-full w-auto justify-start border-0 bg-transparent py-0 focus:ring-0 focus:ring-offset-0 focus-visible:ring-2 [&>svg]:shrink-0 [&>svg]:opacity-100',
							filters.senderId ? 'text-foreground' : 'text-muted-foreground',
						)}
					/>
					<Popover>
						<PopoverTrigger asChild>
							<button type="button" className={cn(QUIET_BUTTON, range ? 'text-foreground' : 'text-muted-foreground')} data-testid="chat-search-dates">
								<span className="truncate">{range ?? t('chat_search.any_date')}</span>
								<IconChevronDown className="h-4 w-4 shrink-0" aria-hidden />
							</button>
						</PopoverTrigger>
						<PopoverContent align="end" onOpenAutoFocus={(e) => e.preventDefault()} className={popoverClass} data-testid="chat-search-filters">
							{dateFields}
							{range && clearButton(t('chat_search.clear_dates'), { ...filters, from: '', to: '' })}
						</PopoverContent>
					</Popover>
				</>
			)}
		</div>
	);
}

function SenderSelect({ channel, value, onChange, className }: { channel: Channel; value: string; onChange: (senderId: string) => void; className: string }) {
	const { t } = useTranslation();
	const names = channel.member_names ?? NO_NAMES;
	const senders = useMemo(
		() => [...new Set([...(channel.members ?? []), ...Object.keys(names)])].sort((a, b) => (names[a] ?? a).localeCompare(names[b] ?? b)),
		[channel.members, names],
	);
	return (
		<Select value={value || ANY_SENDER} onValueChange={(v) => onChange(v === ANY_SENDER ? '' : v)}>
			<SelectTrigger className={className} aria-label={t('chat_search.sender')} data-testid="chat-search-sender">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value={ANY_SENDER}>{t('chat_search.any_sender')}</SelectItem>
				{senders.map((id) => (
					<SelectItem key={id} value={id}>
						{names[id] || id}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
