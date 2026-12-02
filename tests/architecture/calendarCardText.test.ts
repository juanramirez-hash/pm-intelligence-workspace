// C-001B: the "Calendario comercial" card of Configuración says what CAL-001 does (business_calendar
// rules the business days; the quota template does not), and that Compras still reads the template.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  CALENDAR_CARD_BODY,
  CALENDAR_CARD_PURCHASING_NOTE,
  CALENDAR_CARD_SUBTITLE,
  CALENDAR_CARD_TITLE,
} from '../../src/features/settings/calendarCardText'

describe('C-001B Configuración › Calendario comercial', () => {
  it('the text is the approved one', () => {
    expect(CALENDAR_CARD_SUBTITLE).toBe('Fuente de los días hábiles con los que se mide el avance y el cierre del mes.')
    expect(CALENDAR_CARD_TITLE).toBe('Calendario de días no laborables')
    expect(CALENDAR_CARD_BODY).toBe(
      'Los días hábiles son de lunes a viernes, menos los feriados oficiales y los días de la empresa que se registran en la sección Calendario de esta pantalla. La plantilla de cuotas ya no define los días hábiles: si difiere del calendario, manda el calendario y se muestra un aviso. Un año sin calendario se cuenta de lunes a viernes y también se avisa.',
    )
    expect(CALENDAR_CARD_PURCHASING_NOTE).toBe('La cobertura de Compras todavía usa los días de la plantilla de cuotas.')
  })

  it('the page shows it, and the old text (no independent calendar, hours from the targets) is gone', () => {
    const page = readFileSync(join(process.cwd(), 'src', 'features', 'settings', 'SettingsPage.tsx'), 'utf8')

    for (const name of ['CALENDAR_CARD_SUBTITLE', 'CALENDAR_CARD_TITLE', 'CALENDAR_CARD_BODY', 'CALENDAR_CARD_PURCHASING_NOTE']) {
      expect(page, name).toContain(name)
    }

    expect(page).not.toContain('No existe un calendario')
    expect(page).not.toContain('independiente')
    expect(page).not.toContain('dataset de objetivos')
  })
})
