import { fileURLToPath } from 'node:url'
import {
	collectMatrixOwed,
	executeScenarios,
	scanMatrix,
	scanMatrixCases,
	scanMatrixConflicts,
	scanMatrixIdle,
	scanMatrixSilent,
	scanMatrixSpoken,
	scanMatrixTransitions,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import { readMatrix } from '@orkestrel/test/server'
import { describe, expect, it } from 'vitest'
import {
	ABORT_EVENTS,
	ABORT_MATRIX_DIRECTORY,
	ABORT_PARENT_SIGNALS,
	ABORT_SPOKEN_RULES,
	ABORT_STATES,
	ABORT_SURFACES,
	buildAbortScenarios,
	cloneMatrixWithConflictingRow,
	cloneMatrixWithDroppedRow,
	cloneMatrixWithSpokenWhy,
	cloneMatrixWithTransitionTarget,
	collectAbortMatrixCases,
	createAbortScenarioContext,
} from '../../setupServer.js'

const MATRIX_DIRECTORY = fileURLToPath(ABORT_MATRIX_DIRECTORY)
const ABORT_MATRIX = readMatrix(MATRIX_DIRECTORY, 'abort')
const TRANSITION_GUARDS = [{ surface: 'transition' }]

describe('integration — abort decision and transition matrix', () => {
	it('passes structural and static conflict scans across ruled and today views', () => {
		expect(ABORT_MATRIX.rows).toHaveLength(8)
		expect(ABORT_MATRIX.findings).toEqual([])
		expect(scanMatrix(ABORT_MATRIX)).toEqual([])
		expect(scanMatrixConflicts(ABORT_MATRIX.rows, 'ruled')).toEqual([])
		expect(scanMatrixConflicts(ABORT_MATRIX.rows, 'today')).toEqual([])
		expect(collectMatrixOwed([ABORT_MATRIX])).toEqual([])
	})

	it('proves state-event completeness, determinism, reachability, and zero sinks', () => {
		expect(
			scanMatrixTransitions(ABORT_MATRIX, {
				states: ABORT_STATES,
				events: ABORT_EVENTS,
				initial: ['active', 'aborted'],
				terminal: ['aborted'],
				guards: TRANSITION_GUARDS,
				time: 'ruled',
			}),
		).toEqual([])
		expect(
			scanMatrixTransitions(ABORT_MATRIX, {
				states: ABORT_STATES,
				events: ABORT_EVENTS,
				initial: ['active', 'aborted'],
				terminal: ['aborted'],
				guards: TRANSITION_GUARDS,
				time: 'today',
			}),
		).toEqual([])
	})

	it('covers every abort surface, parent-signal state, lifecycle state, and event', () => {
		expect(scanMatrixUnlisted(ABORT_MATRIX, 'surface', ABORT_SURFACES)).toEqual([])
		expect(scanMatrixUnlisted(ABORT_MATRIX, 'parentSignal', ABORT_PARENT_SIGNALS)).toEqual([])
		expect(scanMatrixUnlisted(ABORT_MATRIX, 'from', ABORT_STATES)).toEqual([])
		expect(scanMatrixUnlisted(ABORT_MATRIX, 'event', ABORT_EVENTS)).toEqual([])
	})

	it('matches real Abort executions with zero silent or idle rows', () => {
		const cases = collectAbortMatrixCases()
		const subjects = cases.map((entry) => entry.subject)

		expect(scanMatrixCases(ABORT_MATRIX, cases, 'today')).toEqual([])
		expect(scanMatrixCases(ABORT_MATRIX, cases, 'ruled')).toEqual([])
		expect(
			scanMatrixSilent(
				ABORT_MATRIX,
				subjects.filter((subject) => subject.surface === 'construct'),
				'initial',
				'today',
			),
		).toEqual([])
		expect(
			scanMatrixSilent(
				ABORT_MATRIX,
				subjects.filter((subject) => subject.surface === 'transition'),
				'to',
				'today',
			),
		).toEqual([])
		expect(scanMatrixIdle(ABORT_MATRIX, subjects, 'today')).toEqual([])
		expect(scanMatrixIdle(ABORT_MATRIX, subjects, 'ruled')).toEqual([])
	})

	it('grounds every abort prose rationale concept in checked condition columns', () => {
		expect(scanMatrixSpoken(ABORT_MATRIX, ABORT_SPOKEN_RULES)).toEqual([])
	})

	it('executes sequential Abort transition scenarios without drift', async () => {
		await expect(
			executeScenarios(buildAbortScenarios(), createAbortScenarioContext),
		).resolves.toBeUndefined()
	})
})

describe('integration — abort matrix planted-fault negative controls', () => {
	it('catches a dropped transition row through transition and case scanners', () => {
		const mutated = cloneMatrixWithDroppedRow(ABORT_MATRIX, 'abort-4')
		const transitionFindings = scanMatrixTransitions(mutated, {
			states: ABORT_STATES,
			events: ABORT_EVENTS,
			initial: ['active', 'aborted'],
			terminal: ['aborted'],
			guards: TRANSITION_GUARDS,
			time: 'ruled',
		})
		const caseFindings = scanMatrixCases(mutated, collectAbortMatrixCases(), 'today')

		expect(transitionFindings.some((finding) => finding.id.includes('active'))).toBe(true)
		expect(caseFindings.some((finding) => finding.rule === 'outcome')).toBe(true)
	})

	it('catches a planted conflicting outcome through scanMatrix', () => {
		const mutated = cloneMatrixWithConflictingRow(
			ABORT_MATRIX,
			'abort-4',
			'abort-999',
			'reason',
			'kept',
		)
		const findings = scanMatrix(mutated)

		expect(findings.some((finding) => finding.rule === 'conflict')).toBe(true)
	})

	it('catches an unlisted catalog value through scanMatrixUnlisted', () => {
		const findings = scanMatrixUnlisted(ABORT_MATRIX, 'event', [...ABORT_EVENTS, 'dispose'])

		expect(findings.map((finding) => finding.id)).toEqual(['dispose'])
	})

	it('catches an unreachable state through scanMatrixTransitions', () => {
		const findings = scanMatrixTransitions(ABORT_MATRIX, {
			states: [...ABORT_STATES, 'orphaned'],
			events: ABORT_EVENTS,
			initial: ['active', 'aborted'],
			terminal: ['aborted'],
			guards: TRANSITION_GUARDS,
			time: 'ruled',
		})

		expect(
			findings.some(
				(finding) =>
					finding.id === 'orphaned' && finding.detail === 'state is unreachable from initial',
			),
		).toBe(true)
	})

	it('catches a terminal-state exit through scanMatrixTransitions', () => {
		const mutated = cloneMatrixWithTransitionTarget(ABORT_MATRIX, 'abort-8', 'active')
		const findings = scanMatrixTransitions(mutated, {
			states: ABORT_STATES,
			events: ABORT_EVENTS,
			initial: ['active', 'aborted'],
			terminal: ['aborted'],
			guards: TRANSITION_GUARDS,
			time: 'ruled',
		})

		expect(
			findings.some(
				(finding) =>
					finding.id.includes('aborted') &&
					finding.detail.includes('terminal state transitions to active'),
			),
		).toBe(true)
	})

	it('catches an ungrounded prose concept through scanMatrixSpoken', () => {
		const mutated = cloneMatrixWithSpokenWhy(
			ABORT_MATRIX,
			'abort-4',
			'Without a parent signal abort falls back to defaultError.',
		)
		const findings = scanMatrixSpoken(mutated, ABORT_SPOKEN_RULES)

		expect(
			findings.some((finding) => finding.id === 'abort-4' && finding.rule === 'condition'),
		).toBe(true)
	})
})
