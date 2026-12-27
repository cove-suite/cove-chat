import { IconClose } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';

interface CommandMenuButtonProps {
	open: boolean;
	/** `byKeyboard`: pressed with a key, so the focus should move to the message box, whose arrow keys drive the list. */
	onToggle: (byKeyboard: boolean) => void;
}

/** Opens and closes the bot's command list from the start of the message box. */
export function CommandMenuButton({ open, onToggle }: CommandMenuButtonProps) {
	const { t } = useTranslation();
	return (
		<button
			type="button"
			data-testid="command-menu"
			aria-expanded={open}
			aria-haspopup="listbox"
			// Keep the caret in the composer when the button is pressed.
			onMouseDown={(e) => e.preventDefault()}
			onClick={(e) => onToggle(e.detail === 0)}
			className="me-1 flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			{open && <IconClose size={14} aria-hidden="true" />}
			{t('bots.composer.menu')}
		</button>
	);
}
