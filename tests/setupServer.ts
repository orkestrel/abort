import type { Matrix, MatrixCase, MatrixValue, StateScenario } from '@orkestrel/test'
import type { AbortInterface } from '@src/core'
import { createRecorder, filterMatrixDistinct, requireValue } from '@orkestrel/test'
import { Abort, createAbort } from '@src/core'

/** Resolves the directory storing Markdown decision matrices for `@orkestrel/abort`. */
export const ABORT_MATRIX_DIRECTORY: URL = new URL('./fixtures/matrices', import.meta.url)

/** Lists every matrix surface modeled in `abort.md`. */
export const ABORT_SURFACES: readonly string[] = Object.freeze(['construct', 'transition'])

/** Lists every construction parent-signal state modeled in `abort.md`. */
export const ABORT_PARENT_SIGNALS: readonly string[] = Object.freeze([
	'absent',
	'live',
	'alreadyAborted',
])

/** Lists every lifecycle state modeled in `abort.md`. */
export const ABORT_STATES: readonly string[] = Object.freeze(['active', 'aborted'])

/** Lists every cancellation event modeled in `abort.md`. */
export const ABORT_EVENTS: readonly string[] = Object.freeze([
	'abortOmitted',
	'abortUndefined',
	'abortFalsy',
	'abortValue',
	'parentAbort',
])

/** Maps prose concepts in `abort.md` to the condition columns that ground them. */
export const ABORT_SPOKEN_RULES: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[
		/\bwithout a parent signal\b|\blive parent signal\b|\balready aborted parent\b/iu,
		['parentSignal'],
	],
	[/\bonce aborted\b|\bon active\b/iu, ['from']],
	[/\bfalsy\b/iu, ['event']],
])

function readConstructCase(parentSignal: 'absent' | 'live' | 'alreadyAborted'): MatrixCase {
	const parent = new AbortController()
	if (parentSignal === 'alreadyAborted') parent.abort('prior-reason')
	const handle = parentSignal === 'absent' ? new Abort() : new Abort({ signal: parent.signal })
	const initial = handle.aborted ? 'aborted' : 'active'
	const signalKind = parentSignal === 'absent' ? 'own' : 'composite'
	if (parentSignal === 'live') {
		parent.abort('parent-fired')
		if (!handle.aborted || handle.signal.reason !== 'parent-fired') {
			throw new Error('Expected live composite signal to abort when parent aborts')
		}
	}
	return {
		label: `construct/${parentSignal}`,
		subject: { surface: 'construct', parentSignal },
		observed: { initial, signalKind },
	}
}

function runTransitionCase(
	from: 'active' | 'aborted',
	event: 'abortOmitted' | 'abortUndefined' | 'abortFalsy' | 'abortValue' | 'parentAbort',
	seededOrigin: 'own' | 'bornAborted',
): MatrixCase {
	const parent = new AbortController()
	if (from === 'aborted' && seededOrigin === 'bornAborted') {
		parent.abort('born-reason')
	}
	const handle =
		event === 'parentAbort' || (from === 'aborted' && seededOrigin === 'bornAborted')
			? new Abort({ signal: parent.signal })
			: createAbort()
	const initialReason = 'first-reason'
	if (from === 'aborted' && seededOrigin === 'own') {
		handle.abort(initialReason)
	}
	const fired = createRecorder<readonly []>()
	handle.signal.addEventListener('abort', fired.handler)
	const definedReason = 'explicit-reason'
	const falsyReason = 0
	const parentReason = 'upstream-reason'

	if (event === 'abortOmitted') handle.abort()
	else if (event === 'abortUndefined') handle.abort(undefined)
	else if (event === 'abortFalsy') handle.abort(falsyReason)
	else if (event === 'abortValue') handle.abort(definedReason)
	else parent.abort(parentReason)

	const to = handle.aborted ? 'aborted' : 'active'
	const firedOutcome = fired.count === 1 ? 'once' : fired.count === 0 ? 'none' : 'multiple'
	const reasonOutcome =
		from === 'aborted'
			? Object.is(
					handle.signal.reason,
					seededOrigin === 'bornAborted' ? 'born-reason' : initialReason,
				)
				? 'unchanged'
				: 'mutated'
			: event === 'abortOmitted' || event === 'abortUndefined'
				? handle.signal.reason instanceof DOMException && handle.signal.reason.name === 'AbortError'
					? 'defaultError'
					: 'unexpectedError'
				: event === 'abortFalsy'
					? Object.is(handle.signal.reason, falsyReason)
						? 'kept'
						: 'dropped'
					: event === 'abortValue'
						? Object.is(handle.signal.reason, definedReason)
							? 'kept'
							: 'dropped'
						: Object.is(handle.signal.reason, parentReason)
							? 'parentReason'
							: 'missingParentReason'

	return {
		label: `transition/${from}/${event}/${seededOrigin}`,
		subject: { surface: 'transition', from, event },
		observed: { to, reason: reasonOutcome, fired: firedOutcome },
	}
}

/** Collects real `Abort` `MatrixCase` executions covering construction linking and transitions. */
export function collectAbortMatrixCases(): readonly MatrixCase[] {
	const constructCases = (['absent', 'live', 'alreadyAborted'] as const).map(readConstructCase)
	const activeCases = (
		['abortOmitted', 'abortUndefined', 'abortFalsy', 'abortValue', 'parentAbort'] as const
	).map((event) => runTransitionCase('active', event, 'own'))
	const abortedOwnCases = (
		['abortOmitted', 'abortUndefined', 'abortFalsy', 'abortValue', 'parentAbort'] as const
	).map((event) => runTransitionCase('aborted', event, 'own'))
	const abortedBornCases = (
		['abortOmitted', 'abortUndefined', 'abortFalsy', 'abortValue', 'parentAbort'] as const
	).map((event) => runTransitionCase('aborted', event, 'bornAborted'))

	return filterMatrixDistinct([
		...constructCases,
		...activeCases,
		...abortedOwnCases,
		...abortedBornCases,
	])
}

/** Describes the stateful context used by sequential `Abort` scenarios. */
export interface AbortScenarioContext {
	readonly parent: AbortController
	readonly abort: AbortInterface
	readonly fired: ReturnType<typeof createRecorder<readonly []>>
}

/** Creates a fresh sequential scenario context with a parent-linked `Abort`. */
export function createAbortScenarioContext(): AbortScenarioContext {
	const parent = new AbortController()
	const abort = new Abort({ signal: parent.signal })
	const fired = createRecorder<readonly []>()
	abort.signal.addEventListener('abort', fired.handler)
	return { parent, abort, fired }
}

/** Lists sequential `StateScenario` paths exercising `Abort` idempotency and parent propagation. */
export function buildAbortScenarios(): ReadonlyArray<
	StateScenario<string, string, AbortScenarioContext>
> {
	return [
		{
			transition: {
				name: 'own abort transitions active to aborted and stays idempotent',
				from: 'active',
				event: 'abortFalsy',
				to: 'aborted',
			},
			arrange: () => {},
			act: (context) => {
				context.abort.abort(0)
				context.abort.abort('ignored-second')
			},
			assert: (context) => {
				if (
					!context.abort.aborted ||
					!Object.is(context.abort.signal.reason, 0) ||
					context.fired.count !== 1
				) {
					throw new Error('Expected own falsy abort to stick once')
				}
			},
		},
		{
			transition: {
				name: 'parent abort transitions active child and preserves parent reason',
				from: 'active',
				event: 'parentAbort',
				to: 'aborted',
			},
			arrange: () => {},
			act: (context) => {
				context.parent.abort('parent-stop')
				context.abort.abort('child-too-late')
			},
			assert: (context) => {
				if (
					!context.abort.aborted ||
					context.abort.signal.reason !== 'parent-stop' ||
					context.fired.count !== 1
				) {
					throw new Error('Expected parent abort to propagate downstream and lock reason')
				}
			},
		},
	]
}

/** Clones a matrix with the named row removed for negative-control testing. */
export function cloneMatrixWithDroppedRow(matrix: Matrix, id: string): Matrix {
	return {
		...matrix,
		rows: matrix.rows.filter((row) => row.id !== id),
	}
}

/** Clones a matrix with a duplicated row carrying a conflicting outcome value. */
export function cloneMatrixWithConflictingRow(
	matrix: Matrix,
	sourceId: string,
	duplicateId: string,
	key: string,
	value: MatrixValue,
): Matrix {
	const source = requireValue(
		matrix.rows.find((row) => row.id === sourceId),
		`Missing matrix row: ${sourceId}`,
	)
	const conflicting = {
		...source,
		id: duplicateId,
		outcomes: source.outcomes.map((outcome) => (outcome.key === key ? { key, value } : outcome)),
	}
	return {
		...matrix,
		rows: [...matrix.rows, conflicting],
	}
}

/** Clones a matrix with one row's `to` transition target rewritten. */
export function cloneMatrixWithTransitionTarget(matrix: Matrix, id: string, to: string): Matrix {
	return {
		...matrix,
		rows: matrix.rows.map((row) =>
			row.id === id
				? {
						...row,
						outcomes: row.outcomes.map((outcome) =>
							outcome.key === 'to' ? { key: 'to', value: to } : outcome,
						),
					}
				: row,
		),
	}
}

/** Clones a matrix with one row's `why` rationale rewritten. */
export function cloneMatrixWithSpokenWhy(matrix: Matrix, id: string, why: string): Matrix {
	return {
		...matrix,
		rows: matrix.rows.map((row) => (row.id === id ? { ...row, why } : row)),
	}
}
