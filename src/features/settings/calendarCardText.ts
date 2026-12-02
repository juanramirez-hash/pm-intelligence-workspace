// C-001B: the text of the "Calendario comercial" card of Configuración. Since CAL-001 the business
// days come from business_calendar (Monday to Friday minus the official and company days), not from
// the quota template. The last sentence stays until the forecast of Compras moves to the calendar
// (its own sprint): today it still reads the working days of the quota template.

export const CALENDAR_CARD_SUBTITLE =
  'Fuente de los días hábiles con los que se mide el avance y el cierre del mes.'

export const CALENDAR_CARD_TITLE = 'Calendario de días no laborables'

export const CALENDAR_CARD_BODY =
  'Los días hábiles son de lunes a viernes, menos los feriados oficiales y los días de la empresa que se registran en la sección Calendario de esta pantalla. La plantilla de cuotas ya no define los días hábiles: si difiere del calendario, manda el calendario y se muestra un aviso. Un año sin calendario se cuenta de lunes a viernes y también se avisa.'

export const CALENDAR_CARD_PURCHASING_NOTE =
  'La cobertura de Compras todavía usa los días de la plantilla de cuotas.'
