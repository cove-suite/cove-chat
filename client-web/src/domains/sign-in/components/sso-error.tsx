import { useTranslation } from 'react-i18next';

import { ssoErrorKey } from '../utils/sso';

/** The line on the sign-in card after a provider sign-in that did not work. */
export default function SsoError({ code }: { code: string }) {
	const { t } = useTranslation();
	return (
		<p role="alert" className="mb-4 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-center text-sm text-destructive">
			{t(ssoErrorKey(code))}
		</p>
	);
}
