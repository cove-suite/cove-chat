import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface SpeechSettings {
	/** Read new voice messages in an open chat, with downloaded languages only. */
	autoShow: boolean;
	findLanguage: boolean;
	set: (patch: Partial<Pick<SpeechSettings, 'autoShow' | 'findLanguage'>>) => void;
}

export const useSpeechSettings = create<SpeechSettings>()(
	persist((set) => ({ autoShow: false, findLanguage: true, set: (patch) => set(patch) }), { name: 'cove-speech' }),
);
