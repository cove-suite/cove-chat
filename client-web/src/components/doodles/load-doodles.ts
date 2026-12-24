type DoodleModule = typeof import('./doodles.generated');
export type DoodleName = keyof DoodleModule;

let art: DoodleModule | undefined;
let pending: Promise<void> | undefined;

/** The drawings, once loaded. */
export const doodleArt = (): DoodleModule | undefined => art;

/**
 * Loads the drawings, which are far too big for the main script. The app calls this once it is open, so they are there
 * when needed, also for the offline screen. A failed load leaves the drawing out and is tried again next time.
 */
export function loadDoodles(): Promise<void> {
	pending ??= import('./doodles.generated').then(
		(module) => {
			art = module;
		},
		() => {
			pending = undefined;
		},
	);
	return pending;
}
