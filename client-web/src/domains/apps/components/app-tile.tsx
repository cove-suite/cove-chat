import { ChannelInitialsAvatar } from '@/components/Avatar';

/** An app has no icon here: its tile shows the first letter of its name, in the colour that name gets everywhere. */
export function AppTile({ name, size = 56 }: { name: string; size?: number }) {
	const first = name.trim().split(/\s+/)[0] ?? '';
	return (
		<div aria-hidden className="shrink-0">
			<ChannelInitialsAvatar id={name} name={first} size={size} className="!rounded-2xl" />
		</div>
	);
}
