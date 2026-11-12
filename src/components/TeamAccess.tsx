import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { JOB_ICON, JOB_PRESETS, JOBS, jobFor, MODULES, type Job, type Module } from '../lib/access'
import { useApp } from '../lib/AppContext'
import { dateLocale } from '../lib/dates'
import { confirmDialog } from '../lib/dialog'
import { whatsappLink } from '../lib/messages'
import { supabase } from '../lib/supabase'

interface Member {
  user_id: string
  email: string
  full_name: string | null
  role: string
  job: Job | null
  permissions: Module[]
  created_at: string
}
interface Invite {
  id: string
  email: string
  full_name: string | null
  job: Job
  permissions: Module[]
  token: string
  created_at: string
  expires_at: string
}

export const inviteUrl = (token: string) => `${window.location.origin}/invitation/${token}`

/** Cases à cocher des modules, avec choix rapide d'un rôle */
function AccessEditor({ job, perms, onChange }: { job: Job; perms: Module[]; onChange: (job: Job, perms: Module[]) => void }) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {JOBS.filter((j) => j !== 'custom').map((j) => (
          <button
            key={j}
            type="button"
            onClick={() => onChange(j, [...JOB_PRESETS[j as Exclude<Job, 'custom'>]])}
            className={`rounded-xl px-3 py-2 text-start text-sm ring-1 transition ${job === j ? 'bg-ink text-white ring-ink' : 'bg-white text-ink-soft ring-sand-200 hover:ring-ink/40'}`}
          >
            <div className="font-semibold">
              {JOB_ICON[j]} {t(`team.job_${j}`)}
            </div>
            <div className={`text-[11px] ${job === j ? 'text-sand-200' : 'text-stone-500'}`}>{t(`team.jobHelp_${j}`)}</div>
          </button>
        ))}
      </div>
      <div className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
        {MODULES.map((m) => (
          <label key={m} className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-sand-50">
            <input
              type="checkbox"
              checked={perms.includes(m)}
              className="mt-0.5"
              onChange={(e) => {
                const next = e.target.checked ? [...perms, m] : perms.filter((x) => x !== m)
                // le rôle choisi est conservé : seuls ses accès sont ajustés
                onChange(job === 'custom' ? jobFor(next) : job, next)
              }}
            />
            <span>
              <span className="block text-ink">{t(`team.mod_${m}`)}</span>
              {t(`team.modHelp_${m}`, { defaultValue: '' }) && <span className="block text-[11px] leading-tight text-stone-400">{t(`team.modHelp_${m}`, { defaultValue: '' })}</span>}
            </span>
          </label>
        ))}
      </div>
      {job === 'custom' ? (
        <p className="text-xs text-stone-500">⚙️ {t('team.customHint')}</p>
      ) : (
        jobFor(perms) !== job && <p className="text-xs text-stone-500">✎ {t('team.adjustedHint', { job: t(`team.job_${job}`) })}</p>
      )}
    </div>
  )
}

/** Paramètres → Utilisateurs : comptes des collaborateurs, rôles et invitations */
export function TeamAccess() {
  const { t, i18n } = useTranslation()
  const { property, session } = useApp()
  const locale = dateLocale(i18n.language)
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [editing, setEditing] = useState<{ user: string; job: Job; perms: Module[] } | null>(null)
  const [form, setForm] = useState<{ email: string; name: string; job: Job; perms: Module[] }>({ email: '', name: '', job: 'reception', perms: [...JOB_PRESETS.reception] })
  const [created, setCreated] = useState<Invite | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!property) return
    const [m, i] = await Promise.all([
      supabase.rpc('team_members', { p_property: property.id }),
      supabase.from('property_invites').select('*').eq('property_id', property.id).is('accepted_at', null).order('created_at', { ascending: false }),
    ])
    setMembers((m.data ?? []) as Member[])
    setInvites((i.data ?? []) as Invite[])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  async function invite() {
    if (!property) return
    const email = form.email.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setError(t('team.badEmail'))
    if (!form.perms.length) return setError(t('team.noAccess'))
    if (members.some((m) => m.email.toLowerCase() === email)) return setError(t('team.alreadyMember'))
    setError(null)
    const { data, error } = await supabase
      .from('property_invites')
      .insert({ property_id: property.id, email, full_name: form.name.trim() || null, job: form.job, permissions: form.perms })
      .select('*')
      .single()
    if (error) return setError(error.message)
    setCreated(data as Invite)
    setForm({ email: '', name: '', job: 'reception', perms: [...JOB_PRESETS.reception] })
    load()
  }

  async function saveAccess() {
    if (!property || !editing) return
    if (!editing.perms.length) return setError(t('team.noAccess'))
    const { error } = await supabase.rpc('set_member_access', { p_property: property.id, p_user: editing.user, p_job: editing.job, p_permissions: editing.perms })
    if (error) return setError(error.message)
    setError(null)
    setEditing(null)
    load()
  }

  async function remove(m: Member) {
    if (!property || !(await confirmDialog(t('team.removeConfirm', { name: m.full_name || m.email }), { danger: true, okLabel: t('team.remove') }))) return
    await supabase.rpc('remove_member', { p_property: property.id, p_user: m.user_id })
    load()
  }

  async function revoke(i: Invite) {
    if (!(await confirmDialog(t('team.revokeConfirm', { email: i.email }), { danger: true }))) return
    await supabase.from('property_invites').delete().eq('id', i.id)
    if (created?.id === i.id) setCreated(null)
    load()
  }

  const copy = async (i: Invite) => {
    await navigator.clipboard.writeText(inviteUrl(i.token))
    setCopied(i.id)
    setTimeout(() => setCopied(null), 1500)
  }
  const shareText = (i: Invite) =>
    t('team.shareText', { name: (i.full_name ?? '').split(' ')[0], property: property?.name, job: t(`team.job_${i.job}`), url: inviteUrl(i.token) })

  const inviteLinks = (i: Invite) => (
    <div className="flex flex-wrap gap-2">
      <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => copy(i)}>
        {copied === i.id ? `✓ ${t('team.copied')}` : `🔗 ${t('team.copyLink')}`}
      </button>
      <a className="btn border border-[#25D366] px-3 py-1.5 text-xs text-[#128C7E]" href={whatsappLink(null, shareText(i))} target="_blank" rel="noreferrer">
        💬 WhatsApp
      </a>
      <a className="btn-ghost px-3 py-1.5 text-xs" href={`mailto:${i.email}?subject=${encodeURIComponent(t('team.mailSubject', { property: property?.name }))}&body=${encodeURIComponent(shareText(i))}`}>
        ✉️ {t('team.byEmail')}
      </a>
    </div>
  )

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_520px]">
      <div className="space-y-4">
        <section className="card space-y-3">
          <h2 className="section-title">{t('team.members')}</h2>
          <ul className="divide-y divide-sand-100">
            {members.map((m) => {
              const isOwnerRow = m.role === 'owner'
              const open = editing?.user === m.user_id
              return (
                <li key={m.user_id} className="space-y-3 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sand-100 text-lg">{isOwnerRow ? '👑' : JOB_ICON[m.job ?? 'custom']}</div>
                    <div className="min-w-48 flex-1">
                      <div className="font-semibold text-ink">
                        {m.full_name || m.email}
                        {m.user_id === session?.user.id && <span className="ms-2 text-xs font-normal text-stone-500">({t('team.you')})</span>}
                      </div>
                      <div className="text-xs text-stone-500">
                        {m.email} · {isOwnerRow ? t('team.job_owner') : t(`team.job_${m.job ?? 'custom'}`)}
                      </div>
                      {!isOwnerRow && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {m.permissions.map((p) => (
                            <span key={p} className="rounded bg-sand-100 px-1.5 py-0.5 text-[11px] text-stone-600">
                              {t(`team.mod_${p}`)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    {!isOwnerRow && !open && (
                      <div className="flex gap-2 text-xs">
                        <button className="btn-ghost px-3 py-1.5" onClick={() => setEditing({ user: m.user_id, job: m.job ?? 'custom', perms: [...m.permissions] })}>
                          {t('team.editAccess')}
                        </button>
                        <button className="px-2 text-red-600 hover:underline" onClick={() => remove(m)}>
                          {t('team.remove')}
                        </button>
                      </div>
                    )}
                  </div>
                  {open && editing && (
                    <div className="space-y-3 rounded-xl bg-sand-50 p-3">
                      <AccessEditor job={editing.job} perms={editing.perms} onChange={(job, perms) => setEditing({ ...editing, job, perms })} />
                      <div className="flex justify-end gap-2">
                        <button className="btn-ghost" onClick={() => setEditing(null)}>
                          {t('common.cancel')}
                        </button>
                        <button className="btn-primary" onClick={saveAccess}>
                          {t('common.save')}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>

        {invites.length > 0 && (
          <section className="card space-y-3">
            <h2 className="section-title">{t('team.pending')}</h2>
            <ul className="divide-y divide-sand-100">
              {invites.map((i) => {
                const expired = i.expires_at < new Date().toISOString()
                return (
                  <li key={i.id} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg">{JOB_ICON[i.job]}</span>
                      <span className="font-semibold text-ink">{i.full_name || i.email}</span>
                      <span className="text-xs text-stone-500">
                        {i.email} · {t(`team.job_${i.job}`)}
                      </span>
                      <span className={`chip ms-auto ${expired ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>
                        {expired ? t('team.expired') : t('team.expiresOn', { date: format(parseISO(i.expires_at), 'd MMM', { locale }) })}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {!expired ? inviteLinks(i) : <span />}
                      <button className="text-xs text-red-600 hover:underline" onClick={() => revoke(i)}>
                        {t('team.revoke')}
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </div>

      <aside className="space-y-4">
        {created && (
          <div className="card space-y-3 ring-2 ring-zellige-500/40">
            <h2 className="section-title">✓ {t('team.created')}</h2>
            <p className="text-sm text-ink-soft">{t('team.createdHelp', { email: created.email })}</p>
            <code className="block rounded-lg bg-sand-50 p-2 text-xs break-all text-ink-soft" dir="ltr">
              {inviteUrl(created.token)}
            </code>
            {inviteLinks(created)}
          </div>
        )}
        <div className="card space-y-3">
          <h2 className="section-title">{t('team.invite')}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">{t('team.name')}</label>
              <input className="input" value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('team.email')}</label>
              <input className="input" type="email" dir="ltr" autoComplete="off" value={form.email} maxLength={200} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
          </div>
          <AccessEditor job={form.job} perms={form.perms} onChange={(job, perms) => setForm({ ...form, job, perms })} />
          {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
          <button className="btn-primary w-full" onClick={invite}>
            {t('team.sendInvite')}
          </button>
          <p className="text-xs text-stone-500">{t('team.inviteHelp')}</p>
        </div>
      </aside>
    </div>
  )
}
