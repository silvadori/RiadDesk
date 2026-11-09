import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../../lib/AppContext'
import { supabase } from '../../lib/supabase'

const FIELDS = ['legal_name', 'address', 'ice', 'if_number', 'rc', 'patente'] as const

export function Legal() {
  const { t } = useTranslation()
  const { property, reloadProperties } = useApp()
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map((f) => [f, property?.[f] ?? ''])) as Record<(typeof FIELDS)[number], string>)
  const [msg, setMsg] = useState<string | null>(null)

  const labels: Record<(typeof FIELDS)[number], string> = {
    legal_name: t('acc.legalName'),
    address: t('acc.address'),
    ice: 'ICE',
    if_number: 'IF (identifiant fiscal)',
    rc: 'RC (registre de commerce)',
    patente: 'Patente / Taxe professionnelle',
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!property) return
    const { error } = await supabase
      .from('properties')
      .update(Object.fromEntries(FIELDS.map((f) => [f, form[f] || null])))
      .eq('id', property.id)
    setMsg(error ? error.message : t('acc.saved'))
    if (!error) reloadProperties()
  }

  return (
    <form onSubmit={save} className="card max-w-2xl space-y-4">
      <p className="text-sm text-stone-600">{t('acc.legalHelp')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f} className={f === 'address' || f === 'legal_name' ? 'sm:col-span-2' : ''}>
            <label className="label">{labels[f]}</label>
            <input className="input" value={form[f]} onChange={(e) => setForm({ ...form, [f]: e.target.value })} />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary">{t('common.save')}</button>
        {msg && <span className="text-sm text-zellige-700">{msg}</span>}
      </div>
    </form>
  )
}
