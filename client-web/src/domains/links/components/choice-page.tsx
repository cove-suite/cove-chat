import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox, Label } from '@cove-suite/ui';

import { withName } from '@/domains/sign-in/utils/with-name';
import { APP_NAME } from '@/lib/brand';
import { openAddress, rememberChoice, rememberedChoice, type LinkChoice } from '../choice';
import { appLinkUrl } from '../parse';

/** "Open this chat in the app, or continue here." */
export default function ChoicePage({ path, onContinue }: { path: string; onContinue: () => void }) {
	const { t } = useTranslation();
	const id = useId();
	const [remember, setRemember] = useState(() => rememberedChoice() !== null);
	const appUrl = appLinkUrl(window.location.origin, path);
	const keep = (choice: LinkChoice) => rememberChoice(remember ? choice : null);

	// "The app, the same as last time": tried once; the page stays in case there is no app.
	const tried = useRef(false);
	useEffect(() => {
		if (tried.current || rememberedChoice() !== 'app') return;
		tried.current = true;
		openAddress(appUrl);
	}, [appUrl]);

	return (
		<div className="flex h-screen w-full flex-col items-center justify-center overflow-y-auto bg-background p-6 text-foreground">
			<main className="flex w-full max-w-sm flex-col items-center gap-6">
				<svg aria-hidden="true" width="72" height="72" viewBox="0 0 64 64" className="shrink-0">
					<path d="M22 6H42C54 6 60 12 60 22V32C60 43 54 49 42 49H30L16 59V48.5C9 46 4 40 4 32V22C4 12 10 6 22 6z" className="fill-primary" />
					<g fill="none" strokeWidth="4" strokeLinecap="round" className="stroke-primary-foreground">
						<path d="M16 23q4-5 8 0t8 0t8 0t8 0" />
						<path d="M21 33q2.75-4 5.5 0t5.5 0t5.5 0t5.5 0" />
					</g>
				</svg>
				<div className="flex flex-col gap-1.5 text-center">
					<h1 className="text-balance text-[22px] font-bold leading-snug">{t('links.choice_title', { app: APP_NAME })}</h1>
					<p className="text-[15px] leading-relaxed text-muted-foreground">
						{withName((host) => t('links.choice_body', { host }), window.location.host)}
					</p>
				</div>
				<div className="flex w-full flex-col gap-2.5">
					<Button
						type="button"
						autoFocus
						className="h-11 w-full"
						onClick={() => {
							keep('app');
							openAddress(appUrl);
						}}
					>
						{t('links.open_app')}
					</Button>
					<Button
						type="button"
						variant="outline"
						className="h-11 w-full"
						onClick={() => {
							keep('browser');
							onContinue();
						}}
					>
						{t('links.open_browser')}
					</Button>
				</div>
				<div className="flex min-h-11 items-center gap-2.5">
					<Checkbox id={id} checked={remember} onCheckedChange={(v) => setRemember(v === true)} />
					<Label htmlFor={id} className="cursor-pointer text-sm font-normal text-muted-foreground">
						{t('links.remember')}
					</Label>
				</div>
			</main>
		</div>
	);
}
