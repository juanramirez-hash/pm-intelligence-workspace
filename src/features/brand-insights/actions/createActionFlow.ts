// MB-003: what "Crear acción" does with the answer of POST /api/actions: created
// (201), already open (200, it does not duplicate) or an error (409 when the brand
// has no active PM or has several, 403 without write access).

import {
  InsightsApiError,
  createRuleAction,
} from '../api/insightsApi'

import type {
  CreateActionBody,
  CreateActionResult,
} from '../api/insightsTypes'

import {
  createActionErrorMessage,
} from '../format/insightsFormat'

export type CreateOutcome =
  | { status: 'idle' }
  | { status: 'sending' }
  | { status: 'created', actionId: string }
  | { status: 'exists', actionId: string }
  | { status: 'error', message: string }

/** The path of the Actions of the PM. */
export const ACTIONS_PATH = '/actions'

/** Sends the action and turns the answer (or the error) into what the screen shows. */
export async function runCreateAction(
  body: CreateActionBody,
  create: (body: CreateActionBody) => Promise<CreateActionResult> = createRuleAction,
): Promise<CreateOutcome> {
  try {
    const result = await create(body)

    return { status: result.kind === 'created' ? 'created' : 'exists', actionId: result.actionId }
  } catch (error) {
    if (error instanceof InsightsApiError) {
      return { status: 'error', message: createActionErrorMessage(error.status, error.message) }
    }

    return { status: 'error', message: error instanceof Error ? error.message : 'No se pudo crear la acción.' }
  }
}
