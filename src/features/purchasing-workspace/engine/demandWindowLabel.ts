// C-001B: the periods of the demand window of Compras as a short text ("dic 2025 y jun–dic 2026").
// The window is the month in progress, the 6 months with sales before it and the same month of the
// previous year, so it is not always 8 consecutive months and the text says exactly which ones.

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

interface Month {
  year: number
  month: number
}

function parse(periodId: string): Month | null {
  const match = /^(\d{4})-(\d{2})$/.exec(periodId)

  if (!match) {
    return null
  }

  const month = Number(match[2])

  return month >= 1 && month <= 12
    ? { year: Number(match[1]), month }
    : null
}

const index = (value: Month) => value.year * 12 + value.month

function formatMonth(value: Month, withYear: boolean): string {
  const name = MONTHS[value.month - 1]!

  return withYear ? `${name} ${value.year}` : name
}

function formatRange(first: Month, last: Month): string {
  if (index(first) === index(last)) {
    return formatMonth(first, true)
  }

  return first.year === last.year
    ? `${formatMonth(first, false)}–${formatMonth(last, true)}`
    : `${formatMonth(first, true)}–${formatMonth(last, true)}`
}

export function formatDemandWindow(periodIds: readonly string[]): string | null {
  const months = [...new Set(periodIds)]
    .sort()
    .map(parse)
    .filter((value): value is Month => value !== null)

  if (months.length === 0) {
    return null
  }

  const ranges: string[] = []
  let start = months[0]!
  let previous = months[0]!

  for (const month of months.slice(1)) {
    if (index(month) !== index(previous) + 1) {
      ranges.push(formatRange(start, previous))
      start = month
    }

    previous = month
  }

  ranges.push(formatRange(start, previous))

  return ranges.length === 1
    ? ranges[0]!
    : `${ranges.slice(0, -1).join(', ')} y ${ranges.at(-1)}`
}
