import type { ReactElement } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@cove-suite/ui';

import { saveReminder } from '../hooks/use-reminder-actions';
import { useRemindersStore, type PickerTarget } from '../store/reminders.store';
import { ChoiceItems } from './choice-items';

/** A button that offers the reminder times: "Snooze" on a card, "Change time" in the list. */
export function TimeMenu({ target, children, onPick }: { target: PickerTarget; children: ReactElement; onPick?: () => void }) {
	return (
		<DropdownMenu dir={document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'}>
			<DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
			<DropdownMenuContent align="end" collisionPadding={8} data-no-quick-bar className="w-64" onClick={(e) => e.stopPropagation()}>
				<ChoiceItems
					Item={DropdownMenuItem}
					Separator={DropdownMenuSeparator}
					onAt={(at) => void saveReminder(target, at)}
					onPick={() => {
						useRemindersStore.setState({ picker: target });
						onPick?.();
					}}
				/>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
