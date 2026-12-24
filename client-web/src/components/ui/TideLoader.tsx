import React from 'react';
import i18n from '@/i18n';

const BUBBLE =
	'M22 6H42C54 6 60 12 60 22V32C60 43 54 49 42 49H30L16 59V48.5C9 46 4 40 4 32V22C4 12 10 6 22 6z';
// One wave is 16 units wide, so sliding the water by 16 loops without a jump.
const WATER = `M-32 30q4-5 8 0${'t8 0'.repeat(13)}V80H-32z`;

/** The Cove chat bubble slowly filling and emptying with moving water. It takes the colour of the active theme. */
export const TideLoader: React.FC = () => (
	<svg
		viewBox="0 0 64 64"
		width="96"
		height="96"
		fill="none"
		role="img"
		aria-label={i18n.t('common.loading')}
		className="tide-loader"
	>
		<style>{`
			.tide-loader { color: hsl(var(--primary)); }
			.tide-level { animation: tide-level 3.6s ease-in-out infinite; }
			.tide-flow { animation: tide-flow 1.8s linear infinite; }
			@keyframes tide-level { 0%, 100% { transform: translateY(17px); } 50% { transform: translateY(-9px); } }
			@keyframes tide-flow { to { transform: translateX(16px); } }
			@media (prefers-reduced-motion: reduce) {
				.tide-level, .tide-flow { animation: none; }
			}
		`}</style>
		<clipPath id="tide-bubble">
			<path d={BUBBLE} />
		</clipPath>
		<path d={BUBBLE} fill="currentColor" opacity=".22" />
		<g clipPath="url(#tide-bubble)">
			<g className="tide-level">
				<path className="tide-flow" d={WATER} fill="currentColor" />
			</g>
		</g>
		<path d={BUBBLE} stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" />
	</svg>
);

export default TideLoader;
