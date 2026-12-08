import { useEffect, useState, type FormEvent } from 'react'
import {
  canEdit,
  changeMemberRole,
  claimPendingInvites,
  createHousehold,
  fetchMembers,
  fetchMyHouseholds,
  fetchPendingInvites,
  inviteMember,
  isValidInviteEmail,
  removeMember,
  type Household,
  type HouseholdMember,
  type HouseholdRole,
} from '../lib/household'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso))

function roleLabel(role: HouseholdRole): string {
  return role === 'editar' ? 'Puede editar' : 'Solo puede ver'
}

function HouseholdCard({
  household,
  members,
  userId,
  onReload,
  onError,
  onNotice,
}: {
  household: Household
  members: HouseholdMember[]
  userId: string
  onReload: () => Promise<void>
  onError: (msg: string) => void
  onNotice: (msg: string) => void
}) {
  const [showInvite, setShowInvite] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<HouseholdRole>('ver')
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const readOnly = useReadOnly()

  const isOwner = household.owner_id === userId
  const myMembership = members.find((m) => m.user_id === userId)
  const myRole = myMembership?.role

  async function submitInvite(e: FormEvent) {
    e.preventDefault()
    if (!isValidInviteEmail(inviteEmail)) {
      setInviteError('Escribe un correo válido para invitar.')
      return
    }
    setInviteError(null)
    setBusy(true)
    try {
      await inviteMember(household.id, userId, inviteEmail, inviteRole)
      setShowInvite(false)
      setInviteEmail('')
      setInviteRole('ver')
      onNotice(`Invitación enviada a ${inviteEmail.trim().toLowerCase()}.`)
      await onReload()
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'No se pudo invitar')
    } finally {
      setBusy(false)
    }
  }

  async function changeRole(member: HouseholdMember, role: HouseholdRole) {
    try {
      await changeMemberRole(household.id, member.id, role)
      await onReload()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cambiar el rol')
    }
  }

  async function remove(member: HouseholdMember) {
    const leaving = member.user_id === userId
    const label = leaving
      ? `¿Salir del hogar "${household.name}"? Dejarás de ver lo compartido.`
      : `¿Quitar a ${member.invited_email} del hogar "${household.name}"?`
    if (!window.confirm(label)) return
    try {
      await removeMember(household.id, member.id)
      onNotice(leaving ? `Saliste del hogar "${household.name}".` : `${member.invited_email} ya no es miembro.`)
      await onReload()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo quitar al miembro')
    }
  }

  return (
    <div className="card">
      <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
        <span>
          <strong>{household.name}</strong>
          {isOwner ? (
            <span className="tag" style={{ marginLeft: 8 }}>Dueño</span>
          ) : (
            <span className="muted small" style={{ marginLeft: 8 }}>
              · Mi rol: {myRole ? roleLabel(myRole) : '—'}
            </span>
          )}
        </span>
        <span className="row-end">
          {isOwner && <Button variant="ghost" disabled={readOnly} onClick={() => setShowInvite(true)}>Invitar</Button>}
          {!isOwner && myMembership && (
            <button
              type="button"
              className="link danger"
              disabled={readOnly}
              onClick={() => void remove(myMembership)}
            >
              Salir del hogar
            </button>
          )}
        </span>
      </div>
      {members.length === 0 ? (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          Sin miembros todavía.
        </p>
      ) : (
        <div className="list" style={{ marginTop: 8 }}>
          {members.map((m) => {
            const memberIsOwner = m.user_id === household.owner_id
            const isMe = m.user_id === userId
            return (
              <div key={m.id} className="list-row">
                <span>
                  {m.invited_email}
                  {memberIsOwner && <span className="tag" style={{ marginLeft: 8 }}>Dueño</span>}
                  {isMe && !memberIsOwner && <span className="muted small"> (yo)</span>}
                  <span className="muted small">
                    {' · '}
                    {roleLabel(m.role)}
                    {' · '}
                    {m.status === 'activo' ? 'Activo' : 'Invitación pendiente'}
                  </span>
                </span>
                <span className="row-end">
                  {isOwner && !memberIsOwner && m.status === 'activo' && (
                    <select
                      aria-label={`Rol de ${m.invited_email}`}
                      style={{ width: 'auto' }}
                      value={m.role}
                      disabled={readOnly}
                      onChange={(e) => void changeRole(m, e.target.value as HouseholdRole)}
                    >
                      <option value="ver">Solo puede ver</option>
                      <option value="editar">Puede editar</option>
                    </select>
                  )}
                  {isOwner && !memberIsOwner && (
                    <button
                      type="button"
                      className="link danger"
                      disabled={readOnly}
                      onClick={() => void remove(m)}
                    >
                      Quitar
                    </button>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}
      {!isOwner && myRole && !canEdit(myRole) && (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          Con rol «Solo puede ver» ves las cuentas, movimientos y presupuestos del hogar,
          pero no puedes crear ni modificar nada de lo compartido.
        </p>
      )}
      {showInvite && (
        <Modal title={`Invitar a ${household.name}`} onClose={() => setShowInvite(false)}>
          <form className="stack" onSubmit={submitInvite}>
            <p className="muted small" style={{ margin: 0 }}>
              La persona se une entrando a la app con ese correo y aceptando la
              invitación en esta misma página.
            </p>
            <Field label="Correo de la persona">
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="persona@ejemplo.com"
                required
              />
            </Field>
            <Field label="Rol" hint="«Solo puede ver» solo consulta lo compartido; «Puede editar» también crea y modifica movimientos, cuentas y presupuestos.">
              <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as HouseholdRole)}>
                <option value="ver">Solo puede ver</option>
                <option value="editar">Puede editar</option>
              </select>
            </Field>
            {inviteError && <p className="bad">{inviteError}</p>}
            <Button type="submit" busy={busy} className="btn-block">
              Enviar invitación
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}

export default function HouseholdPage({ userId, userEmail }: { userId: string; userEmail: string }) {
  const readOnly = useReadOnly()
  const [households, setHouseholds] = useState<Household[]>([])
  const [membersByHousehold, setMembersByHousehold] = useState<Record<string, HouseholdMember[]>>({})
  const [pending, setPending] = useState<HouseholdMember[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [newName, setNewName] = useState('')
  const [createError, setCreateError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [hs, invites] = await Promise.all([
        fetchMyHouseholds(userId),
        fetchPendingInvites(userEmail),
      ])
      const membersEntries = await Promise.all(
        hs.map(async (h) => [h.id, await fetchMembers(h.id)] as const),
      )
      setHouseholds(hs)
      setMembersByHousehold(Object.fromEntries(membersEntries))
      setPending(invites)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, userEmail])

  async function submitCreate(e: FormEvent) {
    e.preventDefault()
    if (newName.trim().length < 1 || newName.trim().length > 80) {
      setCreateError('El nombre del hogar debe tener entre 1 y 80 caracteres.')
      return
    }
    setCreateError(null)
    setBusy(true)
    try {
      const household = await createHousehold(userId, userEmail, newName)
      setShowCreate(false)
      setNewName('')
      setNotice(`Hogar "${household.name}" creado. Ahora puedes invitar a tu familia.`)
      await load()
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'No se pudo crear el hogar')
    } finally {
      setBusy(false)
    }
  }

  async function joinPending() {
    setBusy(true)
    setError(null)
    try {
      const claimed = await claimPendingInvites(userEmail)
      setNotice(
        claimed > 0
          ? `Te uniste a ${claimed} ${claimed === 1 ? 'hogar' : 'hogares'}. Ya ves lo compartido.`
          : 'No hay invitaciones pendientes para tu correo.',
      )
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo aceptar la invitación')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Hogar</h1>
        <Button onClick={() => setShowCreate(true)} disabled={readOnly}>+ Hogar</Button>
      </div>

      <div className="card">
        <p style={{ margin: 0 }}>
          Un hogar es tu familia en la app: al unirte, todos los miembros ven lo mismo
          de las <strong>cuentas, los movimientos y los presupuestos</strong>.
        </p>
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          Con rol «Solo puede ver» solo se consulta; con «Puede editar» también se
          crean y modifican movimientos, cuentas y presupuestos. El dueño del hogar
          gestiona los miembros y los roles.
        </p>
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          <strong>No se comparte:</strong> tu PIN ni tus ajustes de seguridad, tus
          categorías, tarjetas de crédito, objetivos de ahorro ni tus viajes.
          Cada quien conserva los suyos.
        </p>
      </div>

      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {notice && <p className="muted">{notice}</p>}

      {!loading && !error && (
        <div className="stack">
          <section>
            <h2 className="section-title">Invitaciones pendientes</h2>
            {pending.length === 0 ? (
              <p className="muted">
                No tienes invitaciones pendientes para {userEmail}.
              </p>
            ) : (
              <div className="card">
                <p style={{ margin: '0 0 8px' }}>
                  Tienes {pending.length} {pending.length === 1 ? 'invitación pendiente' : 'invitaciones pendientes'}
                  {' '}para {userEmail}:
                </p>
                <div className="list">
                  {pending.map((invite) => (
                    <div key={invite.id} className="list-row">
                      <span>
                        Invitación con rol «{roleLabel(invite.role)}»
                        <span className="muted small"> · pendiente desde {fmtDate(invite.created_at)}</span>
                      </span>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 8 }}>
                  <Button busy={busy} disabled={readOnly} onClick={() => void joinPending()}>
                    Unirme
                  </Button>
                </div>
              </div>
            )}
          </section>

          <section>
            <h2 className="section-title">Mis hogares</h2>
            {households.length === 0 ? (
              <p className="muted">
                Aún no perteneces a ningún hogar. Crea uno con «+ Hogar» e invita a tu
                familia por correo, o acepta una invitación pendiente arriba.
              </p>
            ) : (
              households.map((h) => (
                <HouseholdCard
                  key={h.id}
                  household={h}
                  members={membersByHousehold[h.id] ?? []}
                  userId={userId}
                  onReload={load}
                  onError={setError}
                  onNotice={setNotice}
                />
              ))
            )}
          </section>
        </div>
      )}

      {showCreate && (
        <Modal title="Nuevo hogar" onClose={() => setShowCreate(false)}>
          <form className="stack" onSubmit={submitCreate}>
            <Field label="Nombre del hogar" hint="Por ejemplo: Familia Martínez.">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Familia…"
                required
              />
            </Field>
            {createError && <p className="bad">{createError}</p>}
            <Button type="submit" busy={busy} className="btn-block">
              Crear hogar
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
