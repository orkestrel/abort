import type { AbortInterface } from '@src/core'
import { isContractError } from '@orkestrel/contract'
import { Abort, createAbort } from '@src/core'
import { captureError, createRecorder } from '@orkestrel/test'
import { describe, expect, expectTypeOf, it } from 'vitest'

// Abort — a thin traceable wrapper over a native AbortController, with optional
// parent-signal linking. Real signals, no mocks (`AGENTS.md` § Non-negotiable
// rules); aborting is synchronous so no timers are needed here.

describe('Abort', () => {
	it('starts non-aborted on construction', () => {
		const abort = new Abort()

		expect(abort.aborted).toBe(false)
		expect(abort.signal.aborted).toBe(false)
	})

	it('flips aborted and fires signal on abort()', () => {
		const abort = new Abort()
		const fired = createRecorder<readonly []>()
		abort.signal.addEventListener('abort', fired.handler)

		abort.abort()

		expect(abort.aborted).toBe(true)
		expect(abort.signal.aborted).toBe(true)
		expect(fired.count).toBe(1)
	})

	it('propagates the reason on the signal', () => {
		const abort = new Abort()
		const reason = new Error('cancelled')

		abort.abort(reason)

		expect(abort.signal.reason).toBe(reason)
	})

	it('stays idempotent so a second abort(reason2) is a no-op', () => {
		const abort = new Abort()
		const first = new Error('first')
		const second = new Error('second')
		const fired = createRecorder<readonly []>()
		abort.signal.addEventListener('abort', fired.handler)

		abort.abort(first)
		abort.abort(second)

		// Already aborted — the second call neither re-fires nor overwrites the reason.
		expect(abort.signal.reason).toBe(first)
		expect(fired.count).toBe(1)
	})

	it('links a parent signal — a parent that aborts first propagates the parent reason', () => {
		const parent = new AbortController()
		const abort = new Abort({ signal: parent.signal })
		const parentReason = new Error('parent cancelled')

		parent.abort(parentReason)

		// AbortSignal.any carries the reason of whichever source fired it — here the
		// parent, so the linked handle's signal.reason is the parent's reason.
		expect(abort.aborted).toBe(true)
		expect(abort.signal.reason).toBe(parentReason)
	})

	it('links a parent signal — the abort fires when the PARENT aborts', () => {
		const parent = new AbortController()
		const abort = new Abort({ signal: parent.signal })
		const fired = createRecorder<readonly []>()
		abort.signal.addEventListener('abort', fired.handler)

		expect(abort.aborted).toBe(false)

		parent.abort()

		expect(abort.aborted).toBe(true)
		expect(fired.count).toBe(1)
	})

	it('links a parent signal — the abort still fires on its OWN abort()', () => {
		const parent = new AbortController()
		const abort = new Abort({ signal: parent.signal })

		abort.abort()

		expect(abort.aborted).toBe(true)
		expect(parent.signal.aborted).toBe(false)
	})

	it('honors a caller-supplied id', () => {
		const abort = new Abort({ id: 'job-1' })

		expect(abort.id).toBe('job-1')
	})

	it('keeps id stable across reads and unique across instances', () => {
		const abort = new Abort()
		const other = new Abort()

		expect(abort.id).toBe(abort.id)
		expect(abort.id).not.toBe(other.id)
	})

	it('generates distinct default ids across many instances', () => {
		// A UUID collision would silently alias two unrelated cancellations — assert
		// the default `id` is distinct across a large batch, not a pair.
		const ids = new Set(Array.from({ length: 1_000 }, () => new Abort().id))

		expect(ids.size).toBe(1_000)
	})

	// ── Reason-type variety on abort() ───────────────────────────────────────
	//
	// AbortController stores the reason verbatim for any DEFINED value (including
	// falsy ones), but substitutes a default `AbortError` DOMException when the
	// reason is `undefined` (or omitted). A consumer reading `signal.reason` must
	// know which case it is in — these pin every shape the task calls out.

	it('yields a default AbortError DOMException when aborted with no reason', () => {
		const abort = new Abort()

		abort.abort()

		// The platform substitutes a default reason when none is given — it is never
		// left `undefined`, so cancelled work always has something to inspect.
		expect(abort.signal.reason instanceof DOMException).toBe(true)
		expect(abort.signal.reason.name).toBe('AbortError')
	})

	it('treats abort(undefined) as no reason and yields the default AbortError', () => {
		const abort = new Abort()

		abort.abort(undefined)

		expect(abort.signal.reason instanceof DOMException).toBe(true)
		expect(abort.signal.reason.name).toBe('AbortError')
	})

	it('preserves a string reason by identity', () => {
		const abort = new Abort()

		abort.abort('user navigated away')

		expect(abort.signal.reason).toBe('user navigated away')
	})

	it('preserves an object reason by identity', () => {
		const abort = new Abort()
		const reason = { code: 'CANCELLED', detail: 'tab closed' }

		abort.abort(reason)

		expect(abort.signal.reason).toBe(reason)
	})

	it('preserves defined falsy reasons (null, 0, empty string, false) verbatim', () => {
		// Each DEFINED falsy value is a real reason — a naive `if (reason)` guard
		// would wrongly drop these. Object.is proves the exact value survived.
		for (const reason of [null, 0, '', false]) {
			const abort = new Abort()

			abort.abort(reason)

			expect(abort.aborted).toBe(true)
			expect(Object.is(abort.signal.reason, reason)).toBe(true)
		}
	})

	it('preserves NaN as the reason by identity', () => {
		const abort = new Abort()

		abort.abort(Number.NaN)

		// Object.is is the only correct identity check for NaN (=== would be false).
		expect(Object.is(abort.signal.reason, Number.NaN)).toBe(true)
	})

	it('retains the first falsy 0 reason even when followed by a truthy reason', () => {
		const abort = new Abort()

		abort.abort(0)
		abort.abort('too late')

		// Idempotency must not be `if (reason)`-gated: the falsy first reason wins.
		expect(Object.is(abort.signal.reason, 0)).toBe(true)
	})

	it('fires once across triple abort() calls and keeps the first reason', () => {
		const abort = new Abort()
		const first = new Error('first')
		const fired = createRecorder<readonly []>()
		abort.signal.addEventListener('abort', fired.handler)

		abort.abort(first)
		abort.abort(new Error('second'))
		abort.abort(new Error('third'))

		expect(fired.count).toBe(1)
		expect(abort.signal.reason).toBe(first)
	})

	// ── Already-aborted parent at construction ───────────────────────────────
	//
	// A child linked to a parent that has ALREADY aborted is born aborted: the
	// `AbortSignal.any` composite fires synchronously. A real production case —
	// spawning a sub-task under a request whose deadline already blew.

	it('creates a born-aborted handle carrying the parent reason when the parent is already aborted', () => {
		const parent = new AbortController()
		const parentReason = new Error('parent already dead')
		parent.abort(parentReason)

		const abort = new Abort({ signal: parent.signal })

		// Born aborted — no event will ever fire (it aborted before any listener),
		// but `aborted` and `reason` already reflect the parent.
		expect(abort.aborted).toBe(true)
		expect(abort.signal.aborted).toBe(true)
		expect(abort.signal.reason).toBe(parentReason)
	})

	it('keeps a handle born aborted from its parent unchanged on a subsequent own abort', () => {
		const parent = new AbortController()
		const parentReason = new Error('parent dead')
		parent.abort(parentReason)
		const abort = new Abort({ signal: parent.signal })

		abort.abort(new Error('own, too late'))

		// The composite already fired from the parent; the own controller's later
		// abort cannot re-fire it or overwrite the reason.
		expect(abort.aborted).toBe(true)
		expect(abort.signal.reason).toBe(parentReason)
		expect(parent.signal.aborted).toBe(true)
	})

	// ── Chained aborts (Abort whose parent is another Abort's signal) ─────────
	//
	// The real composition shape: link Aborts into a tree by passing one's `signal`
	// as another's parent. Aborting an ancestor must fan through every descendant,
	// and the ancestor's reason must propagate down the whole chain.

	it('chains two levels — aborting the grandparent fans through to the grandchild with the grandparent reason', () => {
		const grandparent = new Abort({ id: 'gp' })
		const parent = new Abort({ id: 'p', signal: grandparent.signal })
		const child = new Abort({ id: 'c', signal: parent.signal })
		const firedParent = createRecorder<readonly []>()
		const firedChild = createRecorder<readonly []>()
		parent.signal.addEventListener('abort', firedParent.handler)
		child.signal.addEventListener('abort', firedChild.handler)

		expect(child.aborted).toBe(false)
		const reason = new Error('grandparent cancelled')

		grandparent.abort(reason)

		// One abort at the root cascades through both linked levels, reason intact.
		expect(parent.aborted).toBe(true)
		expect(child.aborted).toBe(true)
		expect(parent.signal.reason).toBe(reason)
		expect(child.signal.reason).toBe(reason)
		expect(firedParent.count).toBe(1)
		expect(firedChild.count).toBe(1)
	})

	it('chains three levels — a mid-chain own abort fans down but never up', () => {
		const grandparent = new Abort()
		const parent = new Abort({ signal: grandparent.signal })
		const child = new Abort({ signal: parent.signal })

		// Abort the MIDDLE node on its own — the child (downstream) fires, the
		// grandparent (upstream) is untouched: cancellation flows down, not up.
		parent.abort('mid')

		expect(grandparent.aborted).toBe(false)
		expect(parent.aborted).toBe(true)
		expect(child.aborted).toBe(true)
		expect(child.signal.reason).toBe('mid')
	})

	it('fires a chained child on its own abort without disturbing its ancestors', () => {
		const grandparent = new Abort()
		const parent = new Abort({ signal: grandparent.signal })
		const child = new Abort({ signal: parent.signal })

		child.abort('leaf cancelled')

		expect(child.aborted).toBe(true)
		expect(parent.aborted).toBe(false)
		expect(grandparent.aborted).toBe(false)
		expect(child.signal.reason).toBe('leaf cancelled')
	})

	// ── new Abort ↔ createAbort parity ───────────────────────────────────────

	it('matches createAbort behavior for parent linking and reason propagation', () => {
		const parentA = new AbortController()
		const parentB = new AbortController()
		const constructed = new Abort({ id: 'x', signal: parentA.signal })
		const created = createAbort({ id: 'x', signal: parentB.signal })

		const reason = new Error('cascade')
		parentA.abort(reason)
		parentB.abort(reason)

		expect(constructed.id).toBe(created.id)
		expect(constructed.aborted).toBe(created.aborted)
		expect(constructed.signal.reason).toBe(created.signal.reason)
	})

	// ── id absence regression ────────────────────────────────────────────────
	//
	// Omitting `id` falls back to `crypto.randomUUID()`, while an empty string
	// is preserved verbatim (it is not "falsy therefore absent").

	it('generates a non-empty fallback id when id is omitted', () => {
		const abort = new Abort()

		expect(typeof abort.id).toBe('string')
		expect(abort.id.length > 0).toBe(true)
	})

	it('preserves an empty-string id verbatim instead of replacing it', () => {
		const abort = new Abort({ id: '' })

		expect(abort.id).toBe('')
	})

	it('routes invalid construction through the options boundary before signal linking', () => {
		const signal = { aborted: false }
		const error = captureError(() => Reflect.construct(Abort, [{ signal }]))

		expect(isContractError(error)).toBe(true)
		if (!isContractError(error)) throw new Error('Expected a ContractError')
		expect(error.code).toBe('placement')
		expect(error.context).toEqual({
			path: ['options', 'signal'],
			limit: 'native AbortSignal or undefined',
			received: 'object',
		})
	})
})

// ── Type-level shape (positive assertions only) ────────────────────────────

describe('Abort types', () => {
	it('exposes id, signal, aborted, and abort() on AbortInterface', () => {
		expectTypeOf<AbortInterface>().toHaveProperty('id').toEqualTypeOf<string>()
		expectTypeOf<AbortInterface>().toHaveProperty('signal').toEqualTypeOf<AbortSignal>()
		expectTypeOf<AbortInterface>().toHaveProperty('aborted').toEqualTypeOf<boolean>()
		expectTypeOf<AbortInterface['abort']>().toBeFunction()
	})

	it('returns an AbortInterface from createAbort', () => {
		expectTypeOf(createAbort()).toEqualTypeOf<AbortInterface>()
	})
})
