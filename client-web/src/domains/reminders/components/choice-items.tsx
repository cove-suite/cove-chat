import type { ElementType } from 'react';
import { IconCalendar } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';

import { formatClockTime } from '@/utils/datetime';
import { reminderChoices } from '../utils/times';

interface ChoiceItemsProps {
	/** The item and separator of the menu these go in (context menu or dropdown). */
	Item: ElementType;
	Separator: ElementType;
	onAt: (at: Date) => void;
	onPick: () => void;
}

const ITEM = 'cursor-pointer gap-3 rounded-md px-3 py-2 text-[14px]';

/** The ready-made times and "Pick a time", the same wherever a reminder is set. */
export function ChoiceItems({ Item, Separator, onAt, onPick }: ChoiceItemsProps) {
	const { t } = useTranslation();
	return (
		<>
			{reminderChoices(new Date()).map((c) => (
				<Item key={c.id} data-testid={`remind-${c.id}`} className={ITEM} onSelect={() => onAt(c.at)}>
					<span className="min-w-0 flex-1 truncate">{t(`reminders.${c.id}`)}</span>
					<bdi className="ms-3 shrink-0 text-xs text-muted-foreground">{formatClockTime(c.at)}</bdi>
				</Item>
			))}
			<Separator />
			<Item data-testid="remind-pick" className={ITEM} onSelect={onPick}>
				<IconCalendar size={16} aria-hidden />
				<span className="truncate">{t('reminders.pick')}</span>
			</Item>
		</>
	);
}
