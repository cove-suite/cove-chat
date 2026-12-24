import { createElement } from 'react';

import { RemindMenu } from './components/remind-menu';
import { ReminderCard } from './components/reminder-card';
import { ReminderHost } from './components/reminder-host';
import type { RemindersProps } from './lazy';
import { reminderStringsReady } from './strings/register';

function Views(props: RemindersProps) {
	switch (props.part) {
		case 'menu':
			return createElement(RemindMenu, props);
		case 'card':
			return createElement(ReminderCard, props);
		case 'host':
			return createElement(ReminderHost, props);
	}
}

export async function load() {
	await reminderStringsReady();
	return { default: Views };
}

export { onReminderDue, reminderPreview } from './ws-handlers';
