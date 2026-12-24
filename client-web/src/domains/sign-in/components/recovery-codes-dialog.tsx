import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@cove-suite/ui';
import { IconCopy, IconDownload } from '@cove-suite/icons';

import { ModalShell } from '@/components/modal-shell';
import { isWails } from '@/utils/wails';
import { SaveFile } from '@/wailsjs/go/main/App';

const FILE_NAME = 'cove-recovery-codes.txt';

/** Saves the codes as a text file: the Downloads folder on desktop, a browser download otherwise. */
async function saveCodes(text: string): Promise<string | null> {
	if (isWails()) return SaveFile(FILE_NAME, btoa(text));
	const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
	const a = document.createElement('a');
	a.href = url;
	a.download = FILE_NAME;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 100);
	return null;
}

/** Shown once, so only Done closes it: Escape and clicks outside are ignored. */
export default function RecoveryCodesDialog({ codes, onDone }: { codes: string[]; onDone: () => void }) {
	const { t } = useTranslation();
	const text = `${codes.join('\n')}\n`;

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			toast.success(t('signin.copied'));
		} catch {
			toast.error(t('signin.copy_failed'));
		}
	};

	const download = async () => {
		try {
			const path = await saveCodes(text);
			if (path) toast.success(t('signin.saved_to', { path }));
		} catch {
			toast.error(t('errors.unknown'));
		}
	};

	return (
		<ModalShell
			open
			onOpenChange={() => {}}
			hideClose
			title={t('signin.codes_title')}
			description={t('signin.codes_description')}
			size="md"
			footer={
				<>
					<div className="flex gap-2 sm:me-auto">
						<Button variant="outline" onClick={() => void copy()}>
							<IconCopy />
							{t('signin.copy')}
						</Button>
						<Button variant="outline" onClick={() => void download()}>
							<IconDownload />
							{t('signin.download')}
						</Button>
					</div>
					<Button onClick={onDone}>{t('signin.done')}</Button>
				</>
			}
		>
			<ul dir="ltr" className="grid select-text grid-cols-2 gap-x-6 gap-y-2 rounded-lg bg-background p-4 font-mono text-sm text-foreground">
				{codes.map((code) => (
					<li key={code}>{code}</li>
				))}
			</ul>
		</ModalShell>
	);
}
