// SEC-003D: ONE place that hides the profit and margin of a response when the user has no
// cost access (the SEC-003A rule: resolveCostScope + costVisibleForBrand / costVisibleForPortfolio).
//
// Gross profit and margin reveal the cost. Without access they go out as null (never 0), at any
// depth: a brand row, its target, a portfolio, a customer of a lost list, a month of a series.
// The key tells what is a cost figure: gross profit (grossProfit, gross_profit, baseGrossProfit,
// previousGrossProfit, target_gross_profit...), margin (grossMargin, marginVariation,
// previous_gross_margin, gross_margin_mom...) and the gross profit gaps. Revenue is never touched.

const COST_KEY = /gross|margin|profit/i

/**
 * A copy of the value with every cost figure set to null. A value that is not an object or an
 * array (a number, a text) is returned as it is: it only hides keys, never values.
 *
 * @param {unknown} value
 * @param {boolean} costVisible
 */
export function maskCostFields(value, costVisible) {
  if (costVisible) {
    return value
  }

  if (Array.isArray(value)) {
    return value.map((item) => maskCostFields(item, false))
  }

  if (value === null || typeof value !== 'object' || value instanceof Date) {
    return value
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      COST_KEY.test(key) ? null : maskCostFields(item, false),
    ]),
  )
}

/** True when the key of a field is a cost figure (used by the tests of the audit). */
export function isCostKey(key) {
  return COST_KEY.test(key)
}

// -- Actions ------------------------------------------------------------------------
// An action is not a cost report, but two things in it are: the figures of an action whose
// metric is gross profit or gross margin (baseline, target, result), and everything an action
// born from the margin rule of Inteligencia carries (its description and its evidence hold the
// margin of the brand and the target of the quota template).

export const COST_ACTION_METRICS = new Set(['gross_profit', 'gross_margin'])
export const COST_ACTION_RULES = new Set(['inteligencia.margen-bajo-objetivo'])

/** Does this row of pm_action_queue carry cost figures? */
export function isCostAction(action) {
  return COST_ACTION_METRICS.has(action?.metric_kind) || COST_ACTION_RULES.has(action?.origin_rule_code)
}

/**
 * The action as a user without cost access to its brand sees it: the title, status, owner and
 * dates stay; the metric values, the evidence and, for the margin rule, the description go null,
 * with costHidden true. An action with no cost figure is returned as it is.
 *
 * @param {Record<string, unknown>} action a row of pm_action_queue (snake_case)
 * @param {boolean} costVisible
 */
export function maskActionForCost(action, costVisible) {
  if (costVisible || !isCostAction(action)) {
    return action
  }

  return {
    ...action,
    baseline_value: null,
    target_value: null,
    result_value: null,
    evidence: null,
    description: COST_ACTION_RULES.has(action.origin_rule_code) ? null : action.description,
    costHidden: true,
  }
}

/** The events of a masked action: the payload (it carries the recorded result) goes empty. */
export function maskActionEventsForCost(events, masked) {
  return masked
    ? events.map((event) => ({ ...event, payload: {} }))
    : events
}
