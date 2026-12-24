import { Suspense, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconEye, IconEyeOff } from '@cove-suite/icons';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, Input, Button, Label } from '@cove-suite/ui';
import { isWails } from '@/utils/wails';
import { useAuthStore } from '@/store/store';
import { BASE_URL, secondStepChallenge, type APIError } from '@/api/client';
import { APP_NAME } from '@/lib/brand';
import { usePasskeys } from '@/domains/sign-in/hooks/use-passkeys';
import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { lazySignIn } from '@/domains/sign-in/lazy';

const SecondStep = lazySignIn(() => import('@/domains/sign-in/components/second-step'));
const PasskeyLogin = lazySignIn(() => import('@/domains/sign-in/components/passkey-login'));
const SsoLogin = lazySignIn(() => import('@/domains/sign-in/components/sso-login'));
const SsoError = lazySignIn(() => import('@/domains/sign-in/components/sso-error'));

export default function LoginPage() {
	const { t } = useTranslation();
	const login = useAuthStore((state) => state.login);
	const location = useLocation();
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [showPassword, setShowPassword] = useState(false);
	const [error, setError] = useState('');
	const [loading, setLoading] = useState(false);
	// Kept in memory only.
	const [second, setSecond] = useState<{ challenge: string; methods?: string[] } | null>(null);
	const passkeys = usePasskeys();
	const { signIn } = useServerCapabilities();
	const providers = signIn?.sso ?? [];
	// With single sign-on the form opens from a link.
	const [formOpen, setFormOpen] = useState(false);
	const choosing = providers.length > 0 && !formOpen;
	const passwordsOff = signIn?.password === false;
	const navigate = useNavigate();
	const [ssoError] = useState(() => new URLSearchParams(location.search).get('sso_error'));

	// Read once, then taken out of the address.
	useEffect(() => {
		const params = new URLSearchParams(location.search);
		if (!params.has('sso_error')) return;
		params.delete('sso_error');
		const search = params.toString();
		navigate({ pathname: location.pathname, search: search && `?${search}` }, { replace: true, state: location.state });
	}, [location, navigate]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError('');
		if (!username || !password) {
			setError(t('auth.errors.required'));
			return;
		}
		setLoading(true);
		try {
			await login(username, password);
		} catch (err: unknown) {
			const next = secondStepChallenge(err);
			if (next) {
				setSecond({ challenge: next, methods: ((err as APIError).data as { methods?: string[] }).methods });
				setPassword('');
				setShowPassword(false);
			} else {
				setError(t((err as Error).message) || t('auth.errors.login_failed'));
			}
		} finally {
			setLoading(false);
		}
	};

	return (
		<div className="flex h-screen w-full flex-col items-center justify-center bg-background relative overflow-hidden">
			<Card className="w-full max-w-[480px] bg-background border-0 sm:border sm:border-border sm:bg-secondary/50 sm:backdrop-blur-md sm:shadow-lg sm:p-4 text-foreground z-10">
				{second ? (
					<Suspense
						fallback={
							<CardContent className="flex justify-center py-12">
								<span className="spinner" />
							</CardContent>
						}
					>
						<SecondStep
							challenge={second.challenge}
							methods={second.methods}
							onBack={() => setSecond(null)}
							onExpired={() => {
								setSecond(null);
								setError(t('auth.errors.challenge_expired'));
							}}
						/>
					</Suspense>
				) : (
					<>
						<CardHeader className="text-center space-y-2 pb-6">
							<CardTitle className="text-2xl font-bold text-foreground tracking-wide">
								{t('auth.welcome_back')}
							</CardTitle>
							{!choosing && (
								<CardDescription className="text-muted-foreground text-base">
									{t('auth.welcome_back_subtitle')}
								</CardDescription>
							)}
						</CardHeader>
						<CardContent>
							{ssoError && (
								<Suspense fallback={null}>
									<SsoError code={ssoError} />
								</Suspense>
							)}
							{error && (
								<div className="bg-destructive/10 text-destructive text-sm p-3 rounded-md mb-4 border border-destructive/20 text-center">
									{error}
								</div>
							)}
							{choosing ? (
								<Suspense fallback={<div className="flex justify-center py-6"><span className="spinner" /></div>}>
									<SsoLogin providers={providers} ownerOnly={passwordsOff} onUsePassword={() => setFormOpen(true)} />
								</Suspense>
							) : (
								<>
									<form onSubmit={handleSubmit} className="space-y-4">
										<div className="space-y-2">
											<Label
												htmlFor="login-username"
												className="text-xs uppercase font-bold text-muted-foreground"
											>
												{t('auth.username')}
												<span className="text-destructive ms-1">*</span>
											</Label>
											<Input
												id="login-username"
												className="text-[15px]"
												value={username}
												onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
													setUsername(e.target.value)
												}
												autoComplete="username"
												autoCorrect="off"
												autoCapitalize="none"
												autoFocus
												required
											/>
										</div>
										<div className="space-y-2">
											<Label
												htmlFor="login-password"
												className="text-xs uppercase font-bold text-muted-foreground"
											>
												{t('auth.password')}
												<span className="text-destructive ms-1">*</span>
											</Label>
											<div className="relative">
												<Input
													id="login-password"
													type={showPassword ? 'text' : 'password'}
													className="text-[15px] pe-10"
													value={password}
													onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
														setPassword(e.target.value)
													}
													autoComplete="current-password"
													required
												/>
												<button
													type="button"
													onClick={() => setShowPassword((prev) => !prev)}
													className="absolute end-0 top-0 h-full px-3 text-muted-foreground hover:text-foreground focus:outline-none flex items-center justify-center transition-colors"
													aria-label={showPassword ? t('auth.hide_password') : t('auth.show_password')}
													tabIndex={-1}
												>
													{showPassword ? (
														<IconEyeOff className="h-4 w-4" />
													) : (
														<IconEye className="h-4 w-4" />
													)}
												</button>
											</div>
										</div>
										<Button
											type="submit"
											className="w-full h-11 bg-primary hover:opacity-90 text-primary-foreground font-medium text-base mt-2 transition-colors"
											disabled={loading}
										>
											{loading ? <span className="spinner" /> : t('auth.login')}
										</Button>
									</form>

									{passkeys.available && providers.length === 0 && (
										<Suspense fallback={null}>
											<PasskeyLogin />
										</Suspense>
									)}

									{!passwordsOff && (
										<div className="text-sm text-muted-foreground mt-4 text-center">
											{t('auth.need_account')}{' '}
											<Link
												to="/register"
												state={location.state}
												className="text-link hover:underline font-medium"
											>
												{t('auth.register_link')}
											</Link>
										</div>
									)}
								</>
							)}
						</CardContent>
					</>
				)}

				{isWails() && (
					<CardFooter className="flex flex-col items-start gap-2 pt-2">
						<div className="mt-4 pt-4 border-t border-border/10 w-full flex items-center justify-between text-[11px] text-muted-foreground/60 italic">
							<span>{t('auth.connecting_to', { url: BASE_URL })}</span>
							<Link
								to="/connect"
								className="text-link hover:underline not-italic font-medium"
							>
								{t('auth.change_server')}
							</Link>
						</div>
					</CardFooter>
				)}
			</Card>

			<div className="absolute bottom-8 flex flex-col items-center gap-1 opacity-40 hover:opacity-100 transition-opacity duration-300">
				<p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground select-none">
					{t('serverSelect.openSource', { app: APP_NAME })}
				</p>
				<p className="text-[10px] font-medium text-muted-foreground select-none">
					{t('serverSelect.madeBy')} <span className="text-foreground">mjn</span>
				</p>
			</div>
		</div>
	);
}
