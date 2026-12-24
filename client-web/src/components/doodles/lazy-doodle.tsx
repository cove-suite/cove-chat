import { createElement, useEffect, useState } from 'react';

import { DoodleSvg, type DoodleProps } from './doodle-svg';
import { doodleArt, loadDoodles, type DoodleName } from './load-doodles';

/** An illustration whose drawing arrives with the shared art chunk. Until then an empty frame of the same shape holds its place. */
export function LazyDoodle({ name, viewBox, ...props }: DoodleProps & { name: DoodleName; viewBox: string }) {
	const [, setLoaded] = useState(false);
	useEffect(() => {
		if (doodleArt()) return;
		let mounted = true;
		void loadDoodles().then(() => mounted && setLoaded(true));
		return () => {
			mounted = false;
		};
	}, []);

	const art = doodleArt();
	return art ? createElement(art[name], props) : <DoodleSvg viewBox={viewBox} {...props}>{null}</DoodleSvg>;
}
