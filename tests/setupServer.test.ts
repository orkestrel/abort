import { executeScenarios } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	buildAbortScenarios,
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
})
