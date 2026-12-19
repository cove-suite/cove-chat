import '../strings/register';
import '@/domains/location/strings/register';
import { useRef, useState } from 'react';
import { IconWarning } from '@cove-suite/icons';
import { Button, Textarea } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ModalShell } from '@/components/modal-shell';
import { cn } from '@/lib/utils';
import type { Fix } from '@/domains/location/utils/geolocate';
import { geolocationAvailable } from '@/domains/location/utils/geolocate';
import { useActiveSos, launchSos, readFixOrNull } from '../store/active-sos';
import { useCountdown } from '../hooks/use-hold';
import { useSafetyContacts, useSafetySettings } from '../hooks/use-safety';
import { MAX_NOTE, acceptedNames, readSavedNote, saveNote } from '../utils/sos-core';
import { HoldButton } from './hold-button';

interface SosSendDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/** "mina", "mina and ali", "mina, ali and sam". */
function names(list: string[], and: string): string {
	if (list.length <= 1) return list[0] ?? '';
	return `${list.slice(0, -1).join(', ')} ${and} ${list[list.length - 1]}`;
}

/** The big number. Mounted only while counting, so it always starts at 5 and stops the moment it is cancelled. */
function CountdownRing({ onDone }: { onDone: () => void }) {
	const { t } = useTranslation();
	const left = useCountdown(onDone);
	return (
		<div
			className="flex h-32 w-32 items-center justify-center rounded-full border-[6px] border-destructive text-6xl font-bold tabular-nums"
			role="timer"
			aria-live="assertive"
			aria-label={t('sos.send.counting_label', { seconds: left })}
			data-testid="sos-count"
		>
			{left}
		</div>
	);
}

/**
 * The send flow. Step one: an optional note and the round button, held for 2 seconds. Step two: a 5 second countdown
 * with a big Cancel (and "Send now"). The position is asked for when the countdown starts, so the browser's prompt is
 * answered before the SOS goes out; if it is refused or does not come, the SOS is sent without a map and says so.
 */
export function SosSendDialog({ open, onOpenChange }: SosSendDialogProps) {
	const { t } = useTranslation();
	const [step, setStep] = useState<'hold' | 'countdown' | 'sending'>('hold');
	const defaultNote = t('sos.send.note_placeholder');
	// Real text, not a placeholder: what is shown (and counted) is exactly what is sent.
	const [note, setNote] = useState(() => readSavedNote() || defaultNote);
	const contacts = useSafetyContacts(open);
	const settings = useSafetySettings(open);
	const active = useActiveSos((s) => s.sos);
	const fix = useRef<Promise<Fix | null> | null>(null);
	const who = names(acceptedNames(contacts.data ?? []), t('sos.and'));
	const number = settings.data?.emergency_number?.trim();

	const sending = useRef(false);
	const send = async () => {
		if (sending.current) return;
		sending.current = true;
		setStep('sending');
		const position = fix.current ? await Promise.race([fix.current, new Promise<null>((r) => setTimeout(() => r(null), 2_500))]) : null;
		try {
			saveNote(note === defaultNote ? '' : note);
			const r = await launchSos(note, position);
			onOpenChange(false);
			if (!r.located) toast.warning(t(geolocationAvailable() ? 'sos.send.sent_no_location' : 'sos.send.sent_no_location_device'));
			else toast.success(t('sos.send.sent'));
		} catch (err) {
			setStep('hold');
			sending.current = false;
			toast.error(err instanceof Error && err.message ? err.message : t('sos.send.failed'));
		}
	};

	const startCountdown = () => {
		fix.current = readFixOrNull(15_000);
		setStep('countdown');
	};
	const cancel = () => {
		fix.current = null;
		setStep('hold');
	};

	if (active) {
		return (
			<ModalShell open={open} onOpenChange={onOpenChange} title={t('sos.send.title')} size="sm" footer={<Button onClick={() => onOpenChange(false)}>{t('common.close')}</Button>}>
				<p className="text-sm text-muted-foreground">{t('sos.send.already_on')}</p>
			</ModalShell>
		);
	}

	if (step !== 'hold') {
		return (
			<ModalShell
				open={open}
				onOpenChange={(o) => (o ? onOpenChange(true) : (cancel(), onOpenChange(false)))}
				title={t('sos.send.counting')}
				size="sm"
				hideClose
				className="border-2 border-destructive"
				bodyClassName="p-6"
			>
				<div className="flex flex-col items-center gap-4 text-center" data-testid="sos-countdown">
					<p className="flex items-center gap-2 text-base font-bold text-destructive" aria-hidden>
						<IconWarning size={18} />
						{t('sos.send.counting')}
					</p>
					{step === 'countdown' ? <CountdownRing onDone={() => void send()} /> : <div className="flex h-32 w-32 items-center justify-center rounded-full border-[6px] border-destructive text-2xl">…</div>}
					<p className="text-sm">{who ? t('sos.send.goes_to', { names: who }) : t('sos.send.goes_to_nobody')}</p>
					{note.trim() && (
						<p className="max-w-full break-words text-sm text-muted-foreground" dir="auto">
							“{note.trim()}”
						</p>
					)}
					<Button variant="secondary" size="lg" className="h-12 w-full text-base font-bold" onClick={cancel} disabled={step === 'sending'} autoFocus>
						{t('common.cancel')}
					</Button>
					<button type="button" className={cn('cursor-pointer text-sm font-semibold text-destructive hover:underline', step === 'sending' && 'pointer-events-none opacity-50')} onClick={() => void send()}>
						{t('sos.send.send_now')}
					</button>
				</div>
			</ModalShell>
		);
	}

	return (
		<ModalShell open={open} onOpenChange={onOpenChange} title={t('sos.send.title')} size="sm" hideClose>
			<div className="flex flex-col items-center gap-4 text-center" data-testid="sos-send">
				<p className="text-sm text-muted-foreground">{who ? t('sos.send.intro', { names: who }) : t('sos.send.intro_nobody')}</p>
				{!who && <p className="text-sm text-muted-foreground">{t('sos.send.no_contacts')}</p>}
				<div className="w-full text-start">
					<label htmlFor="sos-note" className="mb-1 block text-xs font-semibold text-muted-foreground">
						{t('sos.send.note_label')}
					</label>
					<Textarea id="sos-note" value={note} maxLength={MAX_NOTE} rows={2} dir="auto" onChange={(e) => setNote(e.target.value)} />
					<p className="mt-1 text-end text-xs text-muted-foreground tabular-nums">
						{note.length}/{MAX_NOTE}
					</p>
				</div>
				<HoldButton onComplete={startCountdown} />
				<p className="text-xs text-muted-foreground">
					{t('sos.send.let_go')}
					{number ? (
						<>
							{' '}
							{t('sos.send.number')} <b dir="ltr">{number}</b>
						</>
					) : null}
				</p>
				<Button variant="ghost" onClick={() => onOpenChange(false)}>
					{t('common.close')}
				</Button>
			</div>
		</ModalShell>
	);
}

export default SosSendDialog;
