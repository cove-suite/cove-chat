import { useState } from 'react';
import { Button, FormField } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';

import { DateTimePicker } from '@/components/date-time-picker';
import { ModalShell } from '@/components/modal-shell';
import { MAX_AHEAD_MS, MIN_LEAD_MS, validateSendAt } from '@/domains/scheduled/utils/scheduled';
import { saveReminder } from '../hooks/use-reminder-actions';
import type { PickerTarget } from '../store/reminders.store';

/** "Pick a time": the date and time picker that scheduled messages use. */
export function ReminderDialog({ target, onClose }: { target: PickerTarget; onClose: () => void }) {
	const { t } = useTranslation();
	const [at, setAt] = useState(target.initialAt);
	const [busy, setBusy] = useState(false);
	const [now, setNow] = useState(() => new Date());
	const problem = at ? validateSendAt(at, now) : null;

	const submit = async () => {
		if (!at) return;
		// The dialog may have been open a while: the time is checked against the clock again.
		const current = new Date();
		setNow(current);
		if (validateSendAt(at, current)) return;
		setBusy(true);
		const ok = await saveReminder(target, at);
		setBusy(false);
		if (ok) onClose();
	};

	return (
		<ModalShell
			open
			onOpenChange={(open) => !open && !busy && onClose()}
			title={t('reminders.pick')}
			size="sm"
			footer={
				<>
					<Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
						{t('common.cancel')}
					</Button>
					<Button type="button" onClick={() => void submit()} disabled={!at || !!problem || busy}>
						{t('reminders.set')}
					</Button>
				</>
			}
		>
			<div className="space-y-3">
				<FormField label={t('reminders.when')}>
					{(c) => (
						<DateTimePicker
							{...c}
							value={at}
							onChange={setAt}
							minDate={new Date(now.getTime() + MIN_LEAD_MS)}
							maxDate={new Date(now.getTime() + MAX_AHEAD_MS)}
							defaultTime={[(now.getHours() + 1) % 24, 0]}
							clearable={false}
							aria-invalid={!!problem}
						/>
					)}
				</FormField>
				{problem && (
					<p role="alert" className="text-sm text-destructive">
						{t(`reminders.${problem}`)}
					</p>
				)}
			</div>
		</ModalShell>
	);
}
