import { useAuth } from '../auth/useAuth'

import {
  CalendarDays,
  CheckCircle2,
  Database,
  Settings2,
  ShieldCheck,
  Target,
  UserX,
  Users,
} from 'lucide-react'

import {
  useEffect,
  useState,
} from 'react'

import {
  AtlasCard,
} from '../../atlas/components/AtlasCard'

import {
  PageHeader,
} from '../../atlas/layout/PageHeader'

import {
  DEFAULT_NEW_USER_ROLE,
  createSettingsUser,
  deleteSettingsUser,
  loadSettingsBrands,
  loadSettingsUserBrands,
  loadSettingsUsers,
  updateSettingsUser,
  updateSettingsUserBrands,
  type SettingsBrandOption,
  type SettingsUser,
  type SettingsUserRole,
} from './settingsUsersRepository'

import {
  AssistantPmsPanel,
} from './AssistantPmsPanel'

import {
  AgingTargetsSettings,
} from './AgingTargetsSettings'

import {
  CalendarSettings,
} from './CalendarSettings'

import {
  CALENDAR_CARD_BODY,
  CALENDAR_CARD_PURCHASING_NOTE,
  CALENDAR_CARD_SUBTITLE,
  CALENDAR_CARD_TITLE,
} from './calendarCardText'

import {
  ExcludedAccountsSettings,
} from './ExcludedAccountsSettings'

import {
  loadSettingsRoles,
  updateSettingsRole,
  type SettingsRole,
  type SettingsRoleScope,
} from './settingsRolesRepository'

type SettingsSection =
  | 'general'
  | 'users'
  | 'roles'
  | 'calendar'
  | 'aging-targets'
  | 'excluded'
  | 'system'

const sections: Array<{
  id: SettingsSection
  label: string
  description: string
  icon: typeof Settings2
}> = [
  {
    id: 'general',
    label: 'General',
    description:
      'Preferencias globales de la plataforma.',
    icon: Settings2,
  },
  {
    id: 'users',
    label: 'Usuarios',
    description:
      'Usuarios, estado y asignaciones.',
    icon: Users,
  },
  {
    id: 'roles',
    label: 'Roles y permisos',
    description:
      'Alcance y permisos por perfil.',
    icon: ShieldCheck,
  },
  {
    // CAL-001: official holidays and company days; business days = Monday to
    // Friday minus these days.
    id: 'calendar',
    label: 'Calendario',
    description:
      'Días no laborables y días hábiles por mes.',
    icon: CalendarDays,
  },
  {
    // IC-001B: AGING target (MXN) per brand and quarter.
    id: 'aging-targets',
    label: 'Objetivos de AGING',
    description:
      'Objetivo de AGING por marca y trimestre.',
    icon: Target,
  },
  {
    // MB-003: manufacturers of a brand and generic accounts are not customers to recover.
    id: 'excluded',
    label: 'Cuentas excluidas',
    description:
      'Fabricantes y cuentas genéricas que no son clientes por recuperar.',
    icon: UserX,
  },
  {
    id: 'system',
    label: 'Sistema y datos',
    description:
      'Configuración técnica y estado operativo.',
    icon: Database,
  },
]

function GeneralSettings() {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <AtlasCard className="p-6">
        <div className="space-y-5">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Identidad de la plataforma
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Parámetros generales usados en la
              experiencia de PM Intelligence.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Nombre de aplicación
              </label>
              <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800">
                PM Intelligence Workspace
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Zona horaria
              </label>
              <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800">
                America/Mexico_City
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Moneda predeterminada
              </label>
              <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800">
                MXN
              </div>
            </div>
          </div>
        </div>
      </AtlasCard>

      <AtlasCard className="p-6">
        <div className="space-y-5">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Calendario comercial
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {CALENDAR_CARD_SUBTITLE}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
            <div className="flex items-start gap-3">
              <CheckCircle2
                size={20}
                className="mt-0.5 text-emerald-600"
              />

              <div>
                <p className="font-semibold text-emerald-900">
                  {CALENDAR_CARD_TITLE}
                </p>
                <p className="mt-1 text-sm leading-6 text-emerald-700">
                  {CALENDAR_CARD_BODY}{' '}
                  {CALENDAR_CARD_PURCHASING_NOTE}
                </p>
              </div>
            </div>
          </div>
        </div>
      </AtlasCard>
    </div>
  )
}

function UsersSettings() {
  const { user: currentUser } = useAuth()
  const [deletingUserId, setDeletingUserId] = useState<number | null>(null)

  // C-001A: the brand list comes from GET /api/settings/brands (names and keys only), not from
  // the datasets of the browser.
  const [
    brandOptions,
    setBrandOptions,
  ] =
    useState<SettingsBrandOption[]>([])

  useEffect(() => {
    let cancelled = false

    loadSettingsBrands()
      .then((brands) => {
        if (!cancelled) {
          setBrandOptions(brands)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBrandOptions([])
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  const [
    users,
    setUsers,
  ] =
    useState<SettingsUser[]>([])

  const [
    loading,
    setLoading,
  ] =
    useState(true)

  const [
    savingUserId,
    setSavingUserId,
  ] =
    useState<number | null>(null)

  const [
    error,
    setError,
  ] =
    useState<string | null>(null)

  const [
    successMessage,
    setSuccessMessage,
  ] =
    useState<string | null>(null)

  const [
    email,
    setEmail,
  ] =
    useState('')

  const [
    editingNameUserId,
    setEditingNameUserId,
    ] =
  useState<number | null>(null)

const [
  editingNameValue,
  setEditingNameValue,
  ] =
  useState('')

  const [
    name,
    setName,
  ] =
    useState('')

  const [
    role,
    setRole,
  ] =
    useState<SettingsUserRole>(
      DEFAULT_NEW_USER_ROLE,
    )

  const [
    creating,
    setCreating,
  ] =
    useState(false)

    const [
    assignmentUserId,
    setAssignmentUserId,
  ] =
    useState<number | null>(null)

  const [
    assignedBrandIds,
    setAssignedBrandIds,
  ] =
    useState<string[]>([])

  const [
    loadingAssignments,
    setLoadingAssignments,
  ] =
    useState(false)

  const [
    savingAssignments,
    setSavingAssignments,
  ] =
    useState(false)

  const [
    brandSearch,
    setBrandSearch,
  ] =
    useState('')

  const roleOptions: Array<{
    value: SettingsUserRole
    label: string
  }> = [
    {
      value: 'admin',
      label: 'Administrador',
    },
    {
      value: 'manager',
      label: 'Gerente de Ingeniería',
    },
    {
      value: 'pm',
      label: 'Product Manager',
    },
    {
      value: 'engineering',
      label: 'Ingeniero de Marca',
    },
    {
      // NAV-002: sees the brands of its linked PMs ("PMs a cargo").
      value: 'assistant',
      label: 'Auxiliar',
    },
  ]

  const getRoleLabel = (
    value: SettingsUserRole,
  ) =>
    roleOptions.find(
      (option) =>
        option.value === value,
    )?.label ?? value

  const refreshUsers =
    async () => {
      try {
        setLoading(true)
        setError(null)

        const loadedUsers =
          await loadSettingsUsers()

        setUsers(loadedUsers)
      } catch (loadError) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : 'No fue posible cargar los usuarios.',
        )
      } finally {
        setLoading(false)
      }
    }

    const handleOpenAssignments =
    async (
      user: SettingsUser,
    ) => {
      try {
        setAssignmentUserId(
          user.id,
        )
        setAssignedBrandIds([])
        setBrandSearch('')
        setLoadingAssignments(true)
        setError(null)
        setSuccessMessage(null)

        const loadedBrandIds =
          await loadSettingsUserBrands(
            user.id,
          )

        setAssignedBrandIds(
          loadedBrandIds,
        )
      } catch (assignmentError) {
        setAssignmentUserId(null)

        setError(
          assignmentError instanceof Error
            ? assignmentError.message
            : 'No fue posible cargar las marcas asignadas.',
        )
      } finally {
        setLoadingAssignments(false)
      }
    }

      const handleSaveAssignments =
    async () => {
      if (
        assignmentUserId === null
      ) {
        return
      }

      try {
        setSavingAssignments(true)
        setError(null)
        setSuccessMessage(null)

        const savedBrandIds =
          await updateSettingsUserBrands(
            assignmentUserId,
            assignedBrandIds,
          )

        setAssignedBrandIds(
          savedBrandIds,
        )

        setSuccessMessage(
          'Asignaciones de marcas actualizadas.',
        )
      } catch (assignmentError) {
        setError(
          assignmentError instanceof Error
            ? assignmentError.message
            : 'No fue posible guardar las marcas asignadas.',
        )
      } finally {
        setSavingAssignments(false)
      }
    }

    const filteredBrandOptions =
    brandOptions.filter(
      (brand) => {
        const query =
          brandSearch
            .trim()
            .toLocaleLowerCase(
              'es-MX',
            )

        if (query === '') {
          return true
        }

        return (
          brand.brandName
            .toLocaleLowerCase(
              'es-MX',
            )
            .includes(query) ||
          brand.brandId
            .toLocaleLowerCase(
              'es-MX',
            )
            .includes(query)
        )
      },
    )

  const handleToggleBrand =
    (
      brandId: string,
    ) => {
      setAssignedBrandIds(
        (current) =>
          current.includes(
            brandId,
          )
            ? current.filter(
                (item) =>
                  item !== brandId,
              )
            : [
                ...current,
                brandId,
              ],
      )
    }

  useEffect(() => {
    void refreshUsers()
  }, [])

  const handleCreateUser =
    async (
      event:
        React.FormEvent<HTMLFormElement>,
    ) => {
      event.preventDefault()

      try {
        setCreating(true)
        setError(null)
        setSuccessMessage(null)

        const created =
          await createSettingsUser({
            email,
            name:
              name.trim() === ''
                ? null
                : name.trim(),
            role,
            active: true,
          })

        setUsers(
          (current) =>
            [
              ...current,
              created,
            ].sort(
              (left, right) =>
                (
                  left.name ??
                  left.email
                ).localeCompare(
                  right.name ??
                    right.email,
                  'es-MX',
                ),
            ),
        )

        setEmail('')
        setName('')
        setRole(DEFAULT_NEW_USER_ROLE)

        setSuccessMessage(
          `Usuario ${created.email} autorizado.`,
        )
      } catch (createError) {
        setError(
          createError instanceof Error
            ? createError.message
            : 'No fue posible crear el usuario.',
        )
      } finally {
        setCreating(false)
      }
    }

  // The server keeps at least one active administrator; this only
  // confirms that an administrator means to remove their own access.
  const confirmOwnAdminRemoval = (
    user: SettingsUser,
  ): boolean =>
    Number(currentUser.id) !==
      Number(user.id) ||
    user.role !== 'admin' ||
    window.confirm(
      'Vas a quitarte permisos de administrador. ¿Continuar?',
    )

  // The session user is loaded once by AppShell: reload so the interface
  // reflects an administrator who removed their own access.
  const reloadIfOwnAdminRemoved = (
    updated: SettingsUser,
  ): void => {
    if (
      currentUser.role === 'admin' &&
      Number(currentUser.id) ===
        Number(updated.id) &&
      (
        updated.role !== 'admin' ||
        !updated.active
      )
    ) {
      window.location.reload()
    }
  }

  const handleRoleChange =
    async (
      user: SettingsUser,
      nextRole: SettingsUserRole,
    ) => {
      if (
        nextRole !== 'admin' &&
        !confirmOwnAdminRemoval(user)
      ) {
        return
      }

      try {
        setSavingUserId(user.id)
        setError(null)
        setSuccessMessage(null)

        const updated =
          await updateSettingsUser(
            user.id,
            {
              role: nextRole,
            },
          )

        setUsers(
          (current) =>
            current.map(
              (item) =>
                item.id === updated.id
                  ? updated
                  : item,
            ),
        )

        setSuccessMessage(
          `Rol actualizado para ${updated.email}.`,
        )

        reloadIfOwnAdminRemoved(updated)
      } catch (updateError) {
        setError(
          updateError instanceof Error
            ? updateError.message
            : 'No fue posible actualizar el rol.',
        )
      } finally {
        setSavingUserId(null)
      }
    }

  const handleActiveChange =
    async (
      user: SettingsUser,
    ) => {
      if (
        user.active &&
        !confirmOwnAdminRemoval(user)
      ) {
        return
      }

      try {
        setSavingUserId(user.id)
        setError(null)
        setSuccessMessage(null)

        const updated =
          await updateSettingsUser(
            user.id,
            {
              active: !user.active,
            },
          )

        setUsers(
          (current) =>
            current.map(
              (item) =>
                item.id === updated.id
                  ? updated
                  : item,
            ),
        )

        setSuccessMessage(
          updated.active
            ? `Acceso habilitado para ${updated.email}.`
            : `Acceso deshabilitado para ${updated.email}.`,
        )

        reloadIfOwnAdminRemoved(updated)
      } catch (updateError) {
        setError(
          updateError instanceof Error
            ? updateError.message
            : 'No fue posible cambiar el estado del usuario.',
        )
      } finally {
        setSavingUserId(null)
      }
    }
const handleStartNameEdit =
  (
    user: SettingsUser,
  ) => {
    setEditingNameUserId(
      user.id,
    )

    setEditingNameValue(
      user.name ?? '',
    )

    setError(null)
    setSuccessMessage(null)
  }

const handleSaveName =
  async (
    user: SettingsUser,
  ) => {
    try {
      setSavingUserId(
        user.id,
      )
      setError(null)
      setSuccessMessage(null)

      const updated =
        await updateSettingsUser(
          user.id,
          {
            name:
              editingNameValue
                .trim() === ''
                ? null
                : editingNameValue.trim(),
          },
        )

      setUsers(
        (current) =>
          current.map(
            (item) =>
              item.id === updated.id
                ? updated
                : item,
          ),
      )

      setEditingNameUserId(null)
      setEditingNameValue('')

      setSuccessMessage(
        `Nombre actualizado para ${updated.email}.`,
      )
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : 'No fue posible actualizar el nombre.',
      )
    } finally {
      setSavingUserId(null)
    }
  }

  const handleDeleteUser = async (user: SettingsUser) => {
    if (
      currentUser.role !== 'admin' ||
      Number(currentUser.id) === Number(user.id) ||
      deletingUserId !== null || savingUserId !== null ||
      savingAssignments || loadingAssignments || loading
    ) {
      return
    }

    const confirmed = window.confirm(
      `¿Eliminar a ${user.name ?? user.email} (${user.email})?\n\n` +
      'Se eliminarán su cuenta, sus asignaciones de marcas y sus sesiones. ' +
      'Las importaciones y los datos comerciales se conservarán. ' +
      'La cuenta no podrá volver a entrar salvo que se autorice de nuevo.\n\n' +
      'Esta acción no se puede deshacer.',
    )

    if (!confirmed) {
      return
    }

    try {
      setDeletingUserId(user.id)
      setError(null)
      setSuccessMessage(null)

      await deleteSettingsUser(user.id)
      setUsers((current) => current.filter((item) => item.id !== user.id))

      if (assignmentUserId === user.id) {
        setAssignmentUserId(null)
        setAssignedBrandIds([])
        setBrandSearch('')
      }
      if (editingNameUserId === user.id) {
        setEditingNameUserId(null)
        setEditingNameValue('')
      }

      setSuccessMessage(`Usuario ${user.email} eliminado.`)
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : 'No fue posible eliminar el usuario.',
      )
    } finally {
      setDeletingUserId(null)
    }
  }

  const formatLastLogin = (
    value: string | null,
  ) => {
    if (!value) {
      return 'Nunca'
    }

    const date = new Date(value)

    if (
      Number.isNaN(
        date.getTime(),
      )
    ) {
      return value
    }

    return new Intl.DateTimeFormat(
      'es-MX',
      {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone:
          'America/Mexico_City',
      },
    ).format(date)
  }

  return (
    <div className="space-y-6">
      <AtlasCard className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-lg font-semibold text-slate-900">
              Administración de usuarios
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Autoriza cuentas, asigna roles y
              habilita o revoca acceso a PM
              Intelligence Workspace.
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              void refreshUsers()
            }
            disabled={loading || deletingUserId !== null}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading
              ? 'Actualizando...'
              : 'Actualizar'}
          </button>
        </div>

        {error && (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        {successMessage && (
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
            {successMessage}
          </div>
        )}
      </AtlasCard>

      <AtlasCard className="p-6">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Autorizar nuevo usuario
          </p>
          <p className="mt-1 text-sm text-slate-500">
            La cuenta podrá autenticarse con
            Google después de ser registrada y
            habilitada.
          </p>
        </div>

        <form
          className="mt-5 grid gap-4 lg:grid-cols-[1.2fr_1fr_0.8fr_auto]"
          onSubmit={
            handleCreateUser
          }
        >
          <div>
            <label
              htmlFor="settings-user-email"
              className="text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              Correo
            </label>

            <input
              id="settings-user-email"
              type="email"
              required
              value={email}
              onChange={(event) =>
                setEmail(
                  event.target.value,
                )
              }
              placeholder="usuario@tecnosinergia.com"
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none transition focus:border-violet-400"
            />
          </div>

          <div>
            <label
              htmlFor="settings-user-name"
              className="text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              Nombre
            </label>

            <input
              id="settings-user-name"
              type="text"
              value={name}
              onChange={(event) =>
                setName(
                  event.target.value,
                )
              }
              placeholder="Nombre completo"
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none transition focus:border-violet-400"
            />
          </div>

          <div>
            <label
              htmlFor="settings-user-role"
              className="text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              Rol
            </label>

            <select
              id="settings-user-role"
              value={role}
              onChange={(event) =>
                setRole(
                  event.target
                    .value as SettingsUserRole,
                )
              }
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none transition focus:border-violet-400"
            >
              {roleOptions.map(
                (option) => (
                  <option
                    key={
                      option.value
                    }
                    value={
                      option.value
                    }
                  >
                    {option.label}
                  </option>
                ),
              )}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {creating
                ? 'Guardando...'
                : 'Autorizar'}
            </button>
          </div>
        </form>
      </AtlasCard>

      <AtlasCard className="overflow-hidden">
        <div className="border-b border-slate-200 p-6">
          <p className="text-sm font-semibold text-slate-900">
            Usuarios autorizados
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {users.length} cuentas registradas
            en la plataforma.
          </p>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Cargando usuarios...
          </div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No hay usuarios registrados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Usuario
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Rol
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Marcas
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Último acceso
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Estado
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Acción
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 bg-white">
                {users.map(
                  (user) => {
                    const isSaving =
                      savingUserId === user.id ||
                      deletingUserId !== null

                    return (
                      <tr
                        key={user.id}
                      >
                        <td className="px-6 py-4">
                          {editingNameUserId === user.id ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editingNameValue}
                              onChange={(event) =>
                                setEditingNameValue(
                                  event.target.value,
                                )
                              }
                              placeholder="Nombre completo"
                              className="w-full min-w-52 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-violet-400"
                            />

                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  void handleSaveName(
                                    user,
                                  )
                                }
                                className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-violet-700 disabled:opacity-50"
                              >
                                Guardar
                              </button>

                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => {
                                  setEditingNameUserId(null)
                                  setEditingNameValue('')
                                }}
                                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                handleStartNameEdit(
                                  user,
                                )
                              }
                              className="text-left text-sm font-semibold text-slate-900 transition hover:text-violet-700"
                            >
                              {user.name ??
                                'Sin nombre'}
                            </button>

                            <p className="mt-1 text-xs text-slate-500">
                              {user.email}
                            </p>
                          </div>
                        )}
                        </td>

                        <td className="px-6 py-4">
                          <select
                            value={
                              user.role
                            }
                            disabled={
                              isSaving
                            }
                            onChange={(
                              event,
                            ) =>
                              void handleRoleChange(
                                user,
                                event
                                  .target
                                  .value as SettingsUserRole,
                              )
                            }
                            aria-label={`Rol de ${user.email}`}
                            className="min-w-48 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-violet-400 disabled:opacity-50"
                          >
                            {roleOptions.map(
                              (
                                option,
                              ) => (
                                <option
                                  key={
                                    option.value
                                  }
                                  value={
                                    option.value
                                  }
                                >
                                  {
                                    option.label
                                  }
                                </option>
                              ),
                            )}
                          </select>

                          <p className="mt-1 text-xs text-slate-400">
                            {getRoleLabel(
                              user.role,
                            )}
                          </p>
                        </td>
                        <td className="px-6 py-4">
                          <button
                            type="button"
                            disabled={
                              isSaving
                            }
                            onClick={() =>
                              void handleOpenAssignments(
                                user,
                              )
                            }
                            className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm font-semibold text-violet-700 transition hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Administrar marcas
                          </button>
                        </td>

                        <td className="px-6 py-4 text-sm text-slate-600">
                          {formatLastLogin(
                            user.last_login_at,
                          )}
                        </td>

                        <td className="px-6 py-4">
                          <span
                            className={[
                              'inline-flex rounded-full px-2.5 py-1 text-xs font-semibold',
                              user.active
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-500',
                            ].join(
                              ' ',
                            )}
                          >
                            {user.active
                              ? 'Habilitado'
                              : 'Deshabilitado'}
                          </span>
                        </td>

                        <td className="px-6 py-4 text-right">
                          <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            disabled={
                              isSaving
                            }
                            onClick={() =>
                              void handleActiveChange(
                                user,
                              )
                            }
                            className={[
                              'rounded-xl border px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
                              user.active
                                ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
                            ].join(
                              ' ',
                            )}
                          >
                            {isSaving
                              ? 'Guardando...'
                              : user.active
                                ? 'Deshabilitar'
                                : 'Habilitar'}
                          </button>
                          {currentUser.role === 'admin' && (
                            <button
                              type="button"
                              disabled={
                                isSaving || savingUserId !== null ||
                                savingAssignments || loadingAssignments ||
                                Number(currentUser.id) === Number(user.id)
                              }
                              title={
                                Number(currentUser.id) === Number(user.id)
                                  ? 'No puedes eliminar tu propia cuenta'
                                  : `Eliminar a ${user.email}`
                              }
                              aria-label={`Eliminar a ${user.email}`}
                              onClick={() => void handleDeleteUser(user)}
                              className="rounded-xl border border-red-300 bg-white px-3 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {deletingUserId === user.id ? 'Eliminando...' : 'Eliminar'}
                            </button>
                          )}
                          </div>
                        </td>
                      </tr>
                    )
                  },
                )}
              </tbody>
            </table>
          </div>
        )}
      </AtlasCard>

{assignmentUserId !== null &&
  users.find((item) => item.id === assignmentUserId)?.role === 'assistant' && (
  // NAV-002: an assistant also inherits the brands of its PMs.
  <AssistantPmsPanel
    key={assignmentUserId}
    userId={assignmentUserId}
    users={users}
  />
)}

{assignmentUserId !== null && (
  <AtlasCard className="p-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="text-lg font-semibold text-slate-900">
          Asignación de marcas
        </p>

        <p className="mt-2 text-sm text-slate-500">
          Usuario:{' '}
          <span className="font-semibold text-slate-700">
            {
              users.find(
                (item) =>
                  item.id ===
                  assignmentUserId,
              )?.name ??
              users.find(
                (item) =>
                  item.id ===
                  assignmentUserId,
              )?.email ??
              'Usuario'
            }
          </span>
        </p>

        <p className="mt-1 text-sm text-slate-500">
          {assignedBrandIds.length}{' '}
          marcas asignadas.
        </p>
      </div>

      <button
        type="button"
        onClick={() => {
          setAssignmentUserId(null)
          setAssignedBrandIds([])
          setBrandSearch('')
        }}
        className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
      >
        Cerrar
      </button>
    </div>

    {loadingAssignments ? (
      <div className="py-10 text-center text-sm text-slate-500">
        Cargando asignaciones...
      </div>
    ) : (
      <>
        <div className="mt-6">
          <label
            htmlFor="settings-brand-search"
            className="text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            Buscar marca
          </label>

          <input
            id="settings-brand-search"
            type="search"
            value={brandSearch}
            onChange={(event) =>
              setBrandSearch(
                event.target.value,
              )
            }
            placeholder="Buscar por nombre o ID..."
            className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none transition focus:border-violet-400"
          />
        </div>

        <div className="mt-5 max-h-96 overflow-y-auto rounded-xl border border-slate-200">
          {filteredBrandOptions.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No hay marcas disponibles.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredBrandOptions.map(
                (brand) => {
                  const checked =
                    assignedBrandIds.includes(
                      brand.brandId,
                    )

                  return (
                    <label
                      key={brand.brandId}
                      className="flex cursor-pointer items-center gap-3 px-4 py-3 transition hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          handleToggleBrand(
                            brand.brandId,
                          )
                        }
                        className="h-4 w-4 rounded border-slate-300 text-violet-600"
                      />

                      <div>
                        <p className="text-sm font-semibold text-slate-800">
                          {brand.brandName}
                        </p>

                        <p className="mt-0.5 text-xs text-slate-400">
                          {brand.brandId}
                        </p>
                      </div>
                    </label>
                  )
                },
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            disabled={
              savingAssignments || deletingUserId !== null
            }
            onClick={() =>
              void handleSaveAssignments()
            }
            className="rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {savingAssignments
              ? 'Guardando...'
              : 'Guardar asignaciones'}
          </button>
        </div>
      </>
    )}
  </AtlasCard>
)}

    </div>
  )
}

function RolesSettings() {
  const [roles, setRoles] =
    useState<SettingsRole[]>([])

  const [loading, setLoading] =
    useState(true)

  const [savingRoleKey, setSavingRoleKey] =
    useState<string | null>(null)

  const [error, setError] =
    useState<string | null>(null)

  const [successMessage, setSuccessMessage] =
    useState<string | null>(null)

  const scopeOptions: Array<{
    value: SettingsRoleScope
    label: string
  }> = [
    {
      value: 'all',
      label: 'Acceso total',
    },
    {
      value: 'assigned',
      label: 'Entidades asignadas',
    },
    {
      value: 'pricing',
      label: 'Pricing',
    },
  ]

  const refreshRoles = async () => {
    try {
      setLoading(true)
      setError(null)

      setRoles(
        await loadSettingsRoles(),
      )
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No fue posible cargar los roles.',
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refreshRoles()
  }, [])

  const handleUpdateRole = async (
    role: SettingsRole,
    changes: {
      scope?: SettingsRoleScope
      writeAccess?: boolean
      costAccess?: boolean
      active?: boolean
    },
  ) => {
    try {
      setSavingRoleKey(
        role.role_key,
      )
      setError(null)
      setSuccessMessage(null)

      const updated =
        await updateSettingsRole(
          role.role_key,
          changes,
        )

      setRoles(
        (current) =>
          current.map(
            (item) =>
              item.role_key ===
              updated.role_key
                ? updated
                : item,
          ),
      )

      setSuccessMessage(
        `Rol ${updated.role_name} actualizado.`,
      )
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : 'No fue posible actualizar el rol.',
      )
    } finally {
      setSavingRoleKey(null)
    }
  }

  return (
    <div className="space-y-6">
      <AtlasCard className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-lg font-semibold text-slate-900">
              Roles y permisos
            </p>

            <p className="mt-2 text-sm text-slate-500">
              Administra alcance, escritura y
              disponibilidad de los perfiles.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() =>
              void refreshRoles()
            }
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            {loading
              ? 'Actualizando...'
              : 'Actualizar'}
          </button>
        </div>

        {error && (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        {successMessage && (
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
            {successMessage}
          </div>
        )}
      </AtlasCard>

      <AtlasCard className="overflow-hidden">
        <div className="border-b border-slate-200 p-6">
          <p className="text-sm font-semibold text-slate-900">
            Catálogo de roles
          </p>

          <p className="mt-1 text-sm text-slate-500">
            {roles.length} perfiles configurados.
          </p>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Cargando roles...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-slate-500">
                    Rol
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-slate-500">
                    Alcance
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-slate-500">
                    Escritura
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-slate-500">
                    Ver costos
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-slate-500">
                    Estado
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 bg-white">
                {roles.map((role) => {
                  const isSaving =
                    savingRoleKey ===
                    role.role_key

                  const protectedRole =
                    role.system_role

                  return (
                    <tr key={role.role_key}>
                      <td className="px-6 py-4">
                        <p className="text-sm font-semibold text-slate-900">
                          {role.role_name}
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                          {role.description ??
                            'Sin descripción'}
                        </p>

                        <p className="mt-1 text-[11px] uppercase text-slate-400">
                          {role.role_key}
                        </p>

                        {role.role_key ===
                          'admin' && (
                          <p className="mt-1 text-xs font-medium text-violet-700">
                            El rol Administrador
                            siempre conserva acceso
                            total
                          </p>
                        )}
                      </td>

                      <td className="px-6 py-4">
                        <select
                          value={role.scope}
                          disabled={
                            isSaving ||
                            protectedRole
                          }
                          onChange={(event) =>
                            void handleUpdateRole(
                              role,
                              {
                                scope:
                                  event.target
                                    .value as SettingsRoleScope,
                              },
                            )
                          }
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
                        >
                          {scopeOptions.map(
                            (option) => (
                              <option
                                key={
                                  option.value
                                }
                                value={
                                  option.value
                                }
                              >
                                {option.label}
                              </option>
                            ),
                          )}
                        </select>
                      </td>

                      <td className="px-6 py-4">
                        <button
                          type="button"
                          disabled={
                            isSaving ||
                            protectedRole
                          }
                          onClick={() =>
                            void handleUpdateRole(
                              role,
                              {
                                writeAccess:
                                  !role.write_access,
                              },
                            )
                          }
                          className={[
                            'rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50',
                            role.write_access
                              ? 'bg-violet-50 text-violet-700'
                              : 'bg-slate-100 text-slate-500',
                          ].join(' ')}
                        >
                          {role.write_access
                            ? 'Lectura y escritura'
                            : 'Solo lectura'}
                        </button>
                      </td>

                      <td className="px-6 py-4">
                        <button
                          type="button"
                          disabled={
                            isSaving ||
                            protectedRole
                          }
                          onClick={() =>
                            void handleUpdateRole(
                              role,
                              {
                                costAccess:
                                  !role.cost_access,
                              },
                            )
                          }
                          className={[
                            'rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50',
                            role.cost_access
                              ? 'bg-violet-50 text-violet-700'
                              : 'bg-slate-100 text-slate-500',
                          ].join(' ')}
                        >
                          {role.cost_access
                            ? 'Ve costos'
                            : 'Sin costos'}
                        </button>
                      </td>

                      <td className="px-6 py-4">
                        <button
                          type="button"
                          disabled={
                            isSaving ||
                            protectedRole
                          }
                          onClick={() =>
                            void handleUpdateRole(
                              role,
                              {
                                active:
                                  !role.active,
                              },
                            )
                          }
                          className={[
                            'rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50',
                            role.active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500',
                          ].join(' ')}
                        >
                          {isSaving
                            ? 'Guardando...'
                            : role.active
                              ? 'Activo'
                              : 'Inactivo'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </AtlasCard>
    </div>
  )
}


function SystemSettings() {
  const settings = [
    {
      label: 'Versión de aplicación',
      value: __APP_VERSION__,
    },
    {
      label: 'Persistencia canónica',
      value: 'PostgreSQL',
    },
    {
      label: 'Política de importación',
      value:
        'Staging → Validación → Transformación → Carga',
    },
    {
      label: 'API',
      value: 'pm-intelligence-api',
    },
  ]

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <AtlasCard className="p-6">
        <p className="text-lg font-semibold text-slate-900">
          Plataforma
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Información técnica de solo lectura.
        </p>

        <div className="mt-6 space-y-3">
          {settings.map((setting) => (
            <div
              key={setting.label}
              className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3"
            >
              <span className="text-sm text-slate-500">
                {setting.label}
              </span>
              <span className="text-right text-sm font-semibold text-slate-900">
                {setting.value}
              </span>
            </div>
          ))}
        </div>
      </AtlasCard>

      <AtlasCard className="p-6">
        <p className="text-lg font-semibold text-slate-900">
          Estado operativo
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Componentes principales de la arquitectura.
        </p>

        <div className="mt-6 space-y-3">
          {[
            'Frontend',
            'API',
            'PostgreSQL',
            'Data Center',
          ].map((service) => (
            <div
              key={service}
              className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3"
            >
              <span className="text-sm font-medium text-slate-800">
                {service}
              </span>

              <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Configurado
              </span>
            </div>
          ))}
        </div>
      </AtlasCard>
    </div>
  )
}

export function SettingsPage() {
  const [
    activeSection,
    setActiveSection,
  ] =
    useState<SettingsSection>('general')

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Administración"
        title="Configuración"
        description="Administra la configuración general, usuarios, permisos y parámetros operativos de PM Intelligence."
      />

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {sections.map((section) => {
          const Icon = section.icon
          const isActive =
            section.id === activeSection

          return (
            <button
              key={section.id}
              type="button"
              onClick={() =>
                setActiveSection(section.id)
              }
              className={[
                'rounded-2xl border p-4 text-left transition',
                isActive
                  ? 'border-violet-300 bg-violet-50 shadow-sm'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50',
              ].join(' ')}
            >
              <div className="flex items-start gap-3">
                <div
                  className={[
                    'rounded-xl p-2',
                    isActive
                      ? 'bg-violet-100 text-violet-700'
                      : 'bg-slate-100 text-slate-600',
                  ].join(' ')}
                >
                  <Icon size={18} />
                </div>

                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {section.label}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {section.description}
                  </p>
                </div>
              </div>
            </button>
          )
        })}
      </div>

      {activeSection === 'general' && (
        <GeneralSettings />
      )}

      {activeSection === 'users' && (
        <UsersSettings />
      )}

      {activeSection === 'roles' && (
        <RolesSettings />
      )}

      {activeSection === 'calendar' && (
        <CalendarSettings />
      )}

      {activeSection === 'aging-targets' && (
        <AgingTargetsSettings />
      )}

      {activeSection === 'excluded' && (
        <ExcludedAccountsSettings />
      )}

      {activeSection === 'system' && (
        <SystemSettings />
      )}
    </div>
  )
}