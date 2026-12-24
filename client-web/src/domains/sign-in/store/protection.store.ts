import { create } from 'zustand';

/** "Protect your account": what the API client, the socket and the gate share. In memory only. */
interface ProtectionState {
	/** When the server first refused a request with `protection_required`. */
	refusedAt: number | null;
	/** The app must not load until the account is protected. */
	blocked: boolean;
	/** "Later" was pressed; asks again at the next start or sign-in. */
	later: boolean;
}

export const useProtectionStore = create<ProtectionState>(() => ({ refusedAt: null, blocked: false, later: false }));

/** Many requests can be refused at once; only the first one counts. */
export const protectionRefused = () => {
	if (useProtectionStore.getState().refusedAt === null) useProtectionStore.setState({ refusedAt: Date.now(), blocked: true });
};

export const resetProtectionState = () => useProtectionStore.setState({ refusedAt: null, blocked: false, later: false });
