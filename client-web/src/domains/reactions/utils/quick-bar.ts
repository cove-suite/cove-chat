/** Things with a click of their own: a click on one of them never opens the quick reaction bar. */
const INTERACTIVE =
	'a, button, input, textarea, select, label, summary, video, audio, canvas, [contenteditable="true"], ' +
	'[role="button"], [role="link"], [role="menu"], [role="dialog"], [role="toolbar"], [data-no-quick-bar]';

/** A pointer that moved further than this between press and release was dragging, not clicking. */
const DRAG_SLOP = 4;

/** What was true when the pointer went down on a message row. */
export interface Press {
	x: number;
	y: number;
	pointerType: string;
	hadSelection: boolean;
	/** Puts focus and the caret back into the text field that had them: clicking a message does not take them away. */
	restoreFocus: () => void;
}

/** The press moves the page's selection to the message, so the caret has to be remembered along with the field. */
function rememberFocus(): () => void {
	const field = document.activeElement;
	if (!(field instanceof HTMLElement) || !(field.matches('input, textarea') || field.isContentEditable)) return () => {};
	const selection = window.getSelection();
	// An input keeps its own caret; an editable element does not.
	const caret = selection?.rangeCount && field.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
	return () => {
		field.focus({ preventScroll: true });
		if (caret && selection) {
			selection.removeAllRanges();
			selection.addRange(caret);
		}
	};
}

const hasSelection = () => !!window.getSelection?.()?.toString();

export function readPress(e: { clientX: number; clientY: number; pointerType: string }): Press {
	return { x: e.clientX, y: e.clientY, pointerType: e.pointerType, hadSelection: hasSelection(), restoreFocus: rememberFocus() };
}

/**
 * Whether a click on a message row is a plain one that opens the quick reaction bar: a single left click, not by touch,
 * not the end of a drag or a selection, and not on anything interactive. In the bubble layout it has to land on the
 * bubble; the empty chat beside it is not the message.
 */
export function opensQuickBar(e: React.MouseEvent<HTMLElement>, press: Press | null, bubbleLayout: boolean): boolean {
	const row = e.currentTarget;
	const target = e.target as Element;
	// Clicks inside portals (menus, dialogs, the bar itself) reach the row through React but are not inside it.
	if (!row.contains(target)) return false;
	if (e.defaultPrevented || e.button !== 0 || e.detail > 1 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return false;
	if (press) {
		if (press.pointerType === 'touch' || press.hadSelection) return false;
		if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_SLOP) return false;
	}
	if (hasSelection()) return false;
	const hit = target.closest(INTERACTIVE);
	if (hit && row.contains(hit)) return false;
	return !bubbleLayout || !!target.closest('[data-bubble]');
}

/** The scrolling element around a message row. */
export function feedOf(row: HTMLElement): HTMLElement | null {
	for (let el = row.parentElement; el; el = el.parentElement) {
		if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el;
	}
	return null;
}
