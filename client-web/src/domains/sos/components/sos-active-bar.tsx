import '../strings/register';
import { useState } from 'react';
import { Button } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { IconLifeBuoy } from '@/components/icons/cove-extra-icons';
import { useVisibleInterval } from '@/lib/page-activity';
import { addHour, markMistake, markSafe, useActiveSos } from '../store/active-sos';
import { useSafetyContacts } from '../hooks/use-safety';
import { acceptedNames, canExtend, effectiveStatus, sosMinutesLeft } from '../utils/sos-core';

/** "mina", "mina and ali". */
function names(list: string[], and: string): string {
	return list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} ${and} ${list[list.length - 1]}`;
}

/**
 * The bar across the top of every screen while my SOS is running: what is being shared, who with, how long is left,
 * and "I'm safe", "Sent by mistake" and "Add 1 hour". It is a plain (non-sticky) row above the app, so nothing it
 * covers is out of reach.
 */
export function SosActiveBar() {
	const { t } = useTranslation();
	const sos = useActiveSos((s) => s.sos);
	const noLocation = useActiveSos((s) => s.noLocation);
	const contacts = useSafetyContacts(!!sos);
	const [now, setNow] = useState(() => new Date());
	const [busy, setBusy] = useState(false);
	useVisibleInterval(() => setNow(new Date()), sos ? 15_000 : null);
	if (!sos || effectiveStatus(sos, now) !== 'active') return null;

	const left = sosMinutesLeft(sos, now);
	const timeLeft = left >= 60 ? t('sos.bar.left_hours', { hours: Math.floor(left / 60), minutes: left % 60 }) : t('sos.bar.left_minutes', { minutes: left });
	const who = names(acceptedNames(contacts.data ?? []), t('sos.and'));
	const sharing = noLocation ? t('sos.bar.no_location') : who ? t('sos.bar.sharing_with', { names: who }) : t('sos.bar.sharing');

	const run = (fn: () => Promise<void>, done?: string) => async () => {
		setBusy(true);
		try {
			await fn();
			if (done) toast.success(done);
		} catch (e) {
			toast.error(e instanceof Error && e.message ? e.message : t('sos.bar.failed'));
		} finally {
			setBusy(false);
		}
	};

	return (
		<div
			role="region"
			aria-label={t('sos.bar.title')}
			data-testid="sos-active-bar"
			className="relative z-40 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 bg-destructive px-4 py-2 text-destructive-foreground pt-[max(0.5rem,var(--titlebar-h,0px))]"
		>
			<IconLifeBuoy size={22} className="shrink-0" />
			<div className="min-w-0 flex-1 basis-56">
				<p className="text-sm font-bold leading-5">{t('sos.bar.title')}</p>
				<p className="text-[12.5px] leading-4 opacity-95" aria-live="polite">
					{sharing} · {timeLeft}
				</p>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				{canExtend(sos) && (
					<Button variant="ghost" size="sm" className="text-destructive-foreground hover:bg-black/15 hover:text-destructive-foreground" disabled={busy} onClick={run(addHour)}>
						{t('sos.bar.add_hour')}
					</Button>
				)}
				<Button size="sm" className="bg-background font-bold text-foreground hover:bg-background/90" disabled={busy} onClick={run(markSafe, t('sos.bar.safe_done'))}>
					{t('sos.bar.safe')}
				</Button>
				<Button variant="outline" size="sm" className="border-destructive-foreground/70 bg-transparent text-destructive-foreground hover:bg-black/15 hover:text-destructive-foreground" disabled={busy} onClick={run(markMistake, t('sos.bar.mistake_done'))}>
					{t('sos.bar.mistake')}
				</Button>
			</div>
		</div>
	);
}

export default SosActiveBar;
