import { createElement } from 'react';

import i18n from '@/i18n';
import { openChatWhenAvailable } from '@/domains/push/lib/push-messages';
import { useReportJump } from '@/domains/reports/store/report-jump.store';
import { useChannelStore } from '@/store/store';
import CallPrompt from './components/call-prompt';
import { useLinkOverlay } from './overlay';
import { parseLinkPath, type ChatLink } from './parse';
import { linkStringsReady } from './strings/register';

let prompts = 0;

/** Opens the chat of a link the person may see; the message jump and the call question follow it. */
export async function openLinkedChat(link: ChatLink): Promise<void> {
	await linkStringsReady();
	openChatWhenAvailable(link.channelId);
	if (link.messageId) useReportJump.getState().jump(link.channelId, link.messageId, i18n.t('links.message_gone'));
	useLinkOverlay.setState({ node: link.call ? createElement(CallPrompt, { key: ++prompts, channelId: link.channelId }) : null });
}

/**
 * A link used while the app is open. A chat in the list opens in place; anything else goes to the link's own page,
 * which asks the server and says when the chat is not available.
 */
export function openFromApp(path: string): void {
	const link = parseLinkPath(path);
	if (!link) return;
	if (useChannelStore.getState().channels.some((c) => c.id === link.channelId)) {
		void openLinkedChat(link);
		return;
	}
	window.history.pushState({}, '', path);
	window.dispatchEvent(new PopStateEvent('popstate'));
}
