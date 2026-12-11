// IC-001B: text and input helpers of Configuración > Objetivos de AGING.

/** "2026-Q4" → "4.º trimestre de 2026". */
export function quarterLabel(quarter: string): string {
  const [year, number] = quarter.split('-Q')

  return `${number}.º trimestre de ${year}`
}

/** Amount typed by the administrator ("1,061,347" or "1061347.50"); null when it is not a number ≥ 0. */
export function parseTargetInput(value: string): number | null {
  const cleaned = value.replace(/[\s$,]/g, '')

  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return null
  }

  return Number(cleaned)
}
