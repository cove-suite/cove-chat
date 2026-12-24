import type * as React from 'react';

import {
	NoBlockedDoodle,
	NoBotsDoodle,
	NoRequestsDoodle,
	NoScheduledDoodle,
	NoSearchResultsDoodle,
	NoStickersDoodle,
	SearchStartDoodle,
} from './doodles.generated';
import type { DoodleProps } from './doodle-svg';

/** The quiet size (96px high) for lists, pickers and panels, where the full-size illustration would be too much. */
const small = (Doodle: React.FC<DoodleProps>): React.FC<DoodleProps> =>
	function SmallDoodle(props) {
		return <Doodle {...props} className="max-h-24" />;
	};

export const SearchStartArt: React.FC<DoodleProps> = (props) => <SearchStartDoodle {...props} className="max-h-24" />;
export const NoMatchArt: React.FC<DoodleProps> = (props) => <NoSearchResultsDoodle {...props} className="max-h-24" />;
export const NoRequestsArt: React.FC<DoodleProps> = (props) => <NoRequestsDoodle {...props} className="max-h-24" />;
export const NoBotsArt: React.FC<DoodleProps> = (props) => <NoBotsDoodle {...props} className="max-h-24" />;
export const NoStickersArt: React.FC<DoodleProps> = (props) => <NoStickersDoodle {...props} className="max-h-24" />;
export const NoScheduledArt: React.FC<DoodleProps> = (props) => <NoScheduledDoodle {...props} className="max-h-24" />;

/** The gate is wide, so it is a little lower to keep the same weight as the others. */
export const NoBlockedArt: React.FC<DoodleProps> = (props) => <NoBlockedDoodle {...props} className="max-h-20" />;
