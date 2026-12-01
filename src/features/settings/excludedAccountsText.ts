// MB-003: what an excluded account leaves out (shown on Configuración > Cuentas
// excluidas, so the administrator knows what changes).

/** Where an excluded account is left out. */
export const EXCLUDED_ACCOUNTS_EFFECT = [
  'Clientes y productos "por recuperar" de Mi día, de las pestañas Clientes y Productos y de Inteligencia.',
  'El filtro "bajan" de la pestaña Clientes y su conteo.',
  'Los clientes activos de la salud de la marca y las tasas de recuperación de Inteligencia.',
]

export const EXCLUDED_ACCOUNTS_NOTE =
  'Sus ventas se siguen sumando: solo dejan de contarse como clientes por recuperar. Una cuenta de fabricante aplica a una marca; una cuenta genérica (por ejemplo "VENTA PUBLICO GENERAL") aplica a todas las marcas.'
