import { fileURLToPath } from 'node:url'
import { executeScenarios } from '@orkestrel/test'
import { readMatrix } from '@orkestrel/test/server'
import { describe, expect, it } from 'vitest'
import {
	ABORT_MATRIX_DIRECTORY,
	buildAbortScenarios,
	cloneMatrixWithConflictingRow,
	cloneMatrixWithDroppedRow,
	cloneMatrixWithSpokenWhy,
	cloneMatrixWithTransitionTarget,
	collectAbortMatrixCases,
	createAbortScenarioContext,
} from './setupServer.js'

describe('abort matrix verification helpers', () => {
	it('collects distinct construct and transition cases for abort', () => {
		const cases = collectAbortMatrixCases()

		expect(cases).toHaveLength(13)
	})

	it('executes sequential Abort scenarios against fresh parent-linked contexts', async () => {
		await expect(
			executeScenarios(buildAbortScenarios(), createAbortScenarioContext),
		).resolves.toBeUndefined()
	})

	it('clones matrices with dropped, conflicting, retargeted, and spoken mutations without touching the original', () => {
		const matrix = readMatrix(fileURLToPath(ABORT_MATRIX_DIRECTORY), 'abort')
		const originalCount = matrix.rows.length
		const dropped = cloneMatrixWithDroppedRow(matrix, 'abort-1')
		const conflicting = cloneMatrixWithConflictingRow(
			matrix,
			'abort-4',
			'abort-999',
			'to',
			'active',
		)
		const retargeted = cloneMatrixWithTransitionTarget(matrix, 'abort-8', 'active')
		const spoken = cloneMatrixWithSpokenWhy(matrix, 'abort-4', 'Updated spoken rationale.')

		expect(matrix.rows).toHaveLength(originalCount)
		expect(dropped.rows).toHaveLength(originalCount - 1)
		expect(conflicting.rows).toHaveLength(originalCount + 1)
		expect(
			retargeted.rows
				.find((row) => row.id === 'abort-8')
				?.outcomes.find((outcome) => outcome.key === 'to')?.value,
		).toBe('active')
		expect(spoken.rows.find((row) => row.id === 'abort-4')?.why).toBe('Updated spoken rationale.')
	})
})
