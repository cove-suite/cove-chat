import * as React from 'react';

import type { FormatToolbarProps } from './format-toolbar';

const Toolbar = React.lazy(() => import('./format-toolbar'));

export const FormatBar: React.FC<FormatToolbarProps> = (props) => (
	<React.Suspense fallback={null}>
		<Toolbar {...props} />
	</React.Suspense>
);
