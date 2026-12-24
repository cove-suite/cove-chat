import { useState } from 'react';

import { isWails } from '@/utils/wails';
import { OpenServerPage } from '@/wailsjs/go/main/App';
import { apiTestProvider } from '../api/sso-admin.api';
import { serverAddress } from '../utils/sso';

/**
 * Starts one real sign-in with a provider in a new tab. `link` is set when the browser would not open one (the
 * confirmation was not a click), so the person can open it themselves.
 */
export function useProviderTest() {
	const [link, setLink] = useState('');

	const test = async (fields: Parameters<typeof apiTestProvider>[0], password: string) => {
		setLink('');
		// Opened before the request: a tab opened after it would be blocked as a pop-up.
		const tab = isWails() ? null : window.open('', '_blank');
		if (tab) tab.opener = null;
		try {
			const url = serverAddress((await apiTestProvider(fields, password)).url);
			if (isWails()) await OpenServerPage(url);
			else if (tab) tab.location.href = url;
			else setLink(url);
		} catch (err) {
			tab?.close();
			// The desktop shell rejects with a plain string.
			throw typeof err === 'string' ? new Error('errors.unknown', { cause: err }) : err;
		}
	};

	return { test, link };
}
