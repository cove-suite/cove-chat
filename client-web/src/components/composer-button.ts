/**
 * The round buttons of the message box (attach, bot keyboard, scheduled, emoji, send and record): a 32px circle with a
 * 20px icon. Only the fill and colour change, so nothing moves. The pseudo-element widens the touch target to the
 * 36px row height; with the row's 4px gap, neighbouring targets meet but never overlap.
 */
export const composerButtonClass =
	"relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-[background-color,color] duration-[120ms] before:absolute before:-inset-0.5 before:content-[''] hover:bg-hover hover:text-foreground active:bg-selected active:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground";

/** Added to {@link composerButtonClass} while the button's panel is open: a tinted fill that stays on under the pointer. */
export const composerButtonOpenClass =
	'bg-primary/50 text-link hover:bg-primary/50 hover:text-link active:bg-primary/50 active:text-link [.light_&]:bg-primary/20 [.light_&]:hover:bg-primary/20 [.light_&]:active:bg-primary/20';

/** Icon size inside {@link composerButtonClass}. */
export const COMPOSER_ICON_SIZE = 20;
