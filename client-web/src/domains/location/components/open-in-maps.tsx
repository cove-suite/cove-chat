import '../strings/register';
import { IconCopy, IconExternalLink } from '@cove-suite/icons';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { formatCoords, mapLinks } from '../utils/location';

interface OpenInMapsProps {
	lat: number;
	lng: number;
	name?: string;
	/** Classes for the trigger; the default is a small text link. */
	className?: string;
	/** Replaces the trigger's content (the default is an icon and "Open in maps"). */
	children?: React.ReactNode;
}

/** The "Open in maps" menu: OpenStreetMap, Google Maps, Apple Maps, and copy the coordinates. */
export function OpenInMaps({ lat, lng, name, className, children }: OpenInMapsProps) {
	const { t } = useTranslation();
	const links = mapLinks(lat, lng, name);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button type="button" className={cn('inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-link hover:underline', className)}>
					{children ?? (
						<>
							<IconExternalLink size={14} />
							{t('location.open_in_maps')}
						</>
					)}
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="min-w-44 rounded-xl bg-popover p-1">
				{(['osm', 'google', 'apple'] as const).map((k) => (
					<DropdownMenuItem key={k} asChild className="cursor-pointer rounded-lg px-3 py-2 text-sm">
						<a href={links[k]} target="_blank" rel="noopener noreferrer">
							{t(`location.${k}`)}
						</a>
					</DropdownMenuItem>
				))}
				<DropdownMenuSeparator />
				<DropdownMenuItem
					className="cursor-pointer gap-2 rounded-lg px-3 py-2 text-sm"
					onClick={() => {
						void navigator.clipboard?.writeText(formatCoords(lat, lng)).then(() => toast.success(t('location.copied')));
					}}
				>
					<IconCopy size={14} />
					{t('location.copy')}
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
