import { useTranslation } from 'react-i18next';
import { Button } from '@cove-suite/ui';

/** Shown by the desktop app while the sign-in happens in the person's browser. */
export function BrowserWaiting({ onCancel }: { onCancel: () => void }) {
	const { t } = useTranslation();
	return (
		<div className="flex flex-col items-center gap-2 text-center">
			<p role="status" className="text-sm text-muted-foreground">
				{t('signin.waiting_browser')}
			</p>
			<Button type="button" variant="ghost" size="sm" onClick={onCancel}>
				{t('common.cancel')}
			</Button>
		</div>
	);
}
