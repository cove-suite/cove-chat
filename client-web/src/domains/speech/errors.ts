export type SpeechProblem = 'offline' | 'stopped' | 'space' | 'failed';

export class SpeechError extends Error {
	problem: SpeechProblem;
	constructor(problem: SpeechProblem, cause?: unknown) {
		super(problem, { cause });
		this.name = 'SpeechError';
		this.problem = problem;
	}
}
