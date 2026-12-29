import { createElement } from 'react';

import { loadFileBytes } from '@/domains/files/utils/file-bytes';
import { useAuthStore } from '@/store/store';
import { VoiceTextBody, VoiceTextButton, type VoiceTextProps } from './components/voice-text';
import { VoiceTextSettings } from './components/voice-text-settings';
import type { SpeechProps, VoiceOf } from './lazy';
import { speechStringsReady } from './strings/register';
import { speechSupported } from './support';

function propsOf(voice: VoiceOf): VoiceTextProps {
	if ('blobUrl' in voice) {
		const { blobUrl } = voice;
		return { id: blobUrl, channelId: '', persist: false, audio: async () => new Uint8Array(await (await fetch(blobUrl)).arrayBuffer()) };
	}
	const { channelId, message, meta, own } = voice;
	const mine = message.sender_id === useAuthStore.getState().user?.id;
	return {
		id: message.id,
		channelId,
		persist: true,
		own,
		sentAt: mine ? undefined : message.sent_at,
		audio: () => loadFileBytes(channelId, meta, true),
	};
}

function Views(props: SpeechProps) {
	if (!speechSupported()) return null;
	if (props.part === 'settings') return createElement(VoiceTextSettings);
	return createElement(props.part === 'button' ? VoiceTextButton : VoiceTextBody, propsOf(props));
}

export async function load() {
	await speechStringsReady();
	return { default: Views };
}
