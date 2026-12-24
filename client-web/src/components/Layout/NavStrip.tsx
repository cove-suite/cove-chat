import React, { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { IconChat, IconHash, IconList } from '@cove-suite/icons';
import { MacLightsSpacer } from '@/domains/desktop/components/mac-drag-region';
import { isMacDesktop } from '@/domains/desktop/utils/is-mac-desktop';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@cove-suite/ui';
import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { Folders } from '@/domains/folders/lazy';
import type { SidebarTab } from '@/store/app.slice';

/** Space above the first rail button on macOS: just clears the traffic lights (they end about 30px down). */
const MAC_RAIL_TOP = 38;

interface NavStripProps {
	activeTab: SidebarTab;
	onChange: (tab: SidebarTab) => void;
	orientation?: 'vertical' | 'horizontal';
}

const TABS: { id: SidebarTab; icon: React.ElementType; label: string }[] = [
	{ id: 'all', icon: IconList, label: 'search.filter_all' },
	{ id: 'dms', icon: IconChat, label: 'sidebar.direct_messages' },
	{ id: 'channels', icon: IconHash, label: 'search.section_channels' },
];

/** The tab rail. A server with chat folders gets the folder rail (or tab row); the plain one shows while it loads. */
export function NavStrip(props: NavStripProps) {
	const { supports } = useServerCapabilities();
	const plain = <PlainStrip {...props} />;
	if (!supports('chat_folders')) return plain;
	return <Suspense fallback={plain}><Folders part={props.orientation === 'horizontal' ? 'tabs' : 'rail'} /></Suspense>;
}

function PlainStrip({ activeTab, onChange, orientation = 'vertical' }: NavStripProps) {
	const isHorizontal = orientation === 'horizontal';
	// The TABS entries carry i18n keys; they only become words here.
	const { t } = useTranslation();

	return (
		<TooltipProvider delayDuration={150}>
			<div
				className={
					isHorizontal
						? 'flex flex-row items-center justify-around w-full px-2 py-1.5 bg-secondary border-b border-border/50 shrink-0 select-none gap-2'
						: `flex flex-col items-center gap-1 pb-3 ${isMacDesktop() ? 'pt-0' : 'pt-3'} bg-secondary border-e border-border/50 shrink-0 select-none ${
							// On the macOS desktop app the traffic lights sit at the top of this column, so it is wide enough for them.
							isMacDesktop() ? 'w-[72px]' : 'w-12'
						}`
				}
			>
				{!isHorizontal && <MacLightsSpacer height={MAC_RAIL_TOP} />}
				{TABS.map(({ id, icon: Icon, label }) => (
					<Tooltip key={id}>
						<TooltipTrigger asChild>
							<button
								type="button"
								onClick={() => onChange(id)}
								className={`
									relative flex items-center justify-center rounded-md
									transition-all duration-200 cursor-pointer group
									${
										isHorizontal
											? 'flex-1 h-9 gap-1.5 text-xs font-medium'
											: 'w-10 h-10'
									}
									${
										activeTab === id
											? 'bg-primary/15 text-link'
											: 'text-muted-foreground hover:bg-hover-card hover:text-foreground'
									}
								`}
							>
								<Icon size={isHorizontal ? 18 : 20} />
								{isHorizontal && (
									<span className="hidden min-[480px]:inline truncate">{t(label)}</span>
								)}
							</button>
						</TooltipTrigger>
						<TooltipContent side={isHorizontal ? 'bottom' : 'right'} sideOffset={8}>
							{t(label)}
						</TooltipContent>
					</Tooltip>
				))}
			</div>
		</TooltipProvider>
	);
}
