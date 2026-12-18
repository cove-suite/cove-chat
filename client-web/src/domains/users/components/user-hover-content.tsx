import { type ReactNode } from 'react';
import { TooltipContent } from '@cove-suite/ui';

import { useUserBio } from '@/domains/users/hooks/use-user-bio';

/** Just the bio line of a hover card, for tooltips that render their own header. */
export function UserBioLine({ userId, bio: knownBio }: { userId?: string; bio?: string }) {
	const bio = useUserBio(userId, knownBio);
	if (!bio) return null;
	return (
		<div
			dir="auto"
			data-testid="user-hover-bio"
			className="mt-0.5 max-w-64 whitespace-pre-wrap break-words text-xs font-normal leading-4 text-muted-foreground"
		>
			{bio}
		</div>
	);
}

interface UserHoverContentProps {
	userId: string;
	username: string;
	/** Bio from the channel payload, if it was sent with the message/channel. */
	bio?: string;
	side?: 'top' | 'right' | 'bottom' | 'left';
	sideOffset?: number;
	children?: ReactNode;
}

/** Tooltip content for a user avatar: their username and account bio. */
export function UserHoverContent({
	userId,
	username,
	bio,
	side = 'left',
	sideOffset = 8,
	children,
}: UserHoverContentProps) {
	return (
		<TooltipContent side={side} sideOffset={sideOffset} className="max-w-64">
			<div className="break-words font-bold text-foreground">{username}</div>
			<UserBioLine userId={userId} bio={bio} />
			{children}
		</TooltipContent>
	);
}