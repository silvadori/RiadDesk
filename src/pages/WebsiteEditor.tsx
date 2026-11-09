import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../components/PageHeader'
import { ProGate } from '../components/ProGate'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import type { Website } from '../lib/types'

const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

export function WebsiteEditor() {
  return (
    <ProGate feature="website">
      <WebsiteEditorInner />
    </ProGate>
  )
}

function WebsiteEditorInner() {
  const { t } = useTranslation()
  const { property, rooms } = useApp()
  const [site, setSite] = useState<Partial<Website>>({})
  const [exists, setExists] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  const load = useCallback(async () => {
    if (!property) return
    const { data } = await supabase.from('websites').select('*').eq('property_id', property.id).maybeSingle()
    setExists(!!data)
    setSite(
      data ?? {
        slug: slugify(property.name),
        title: property.name,
        tagline: `Riad à ${property.city}`,
        description: '',
        published: false,
        contact_phone: property.whatsapp_phone,
      },
    )
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  async function save(publish?: boolean) {
    if (!property) return
    const payload = {
      property_id: property.id,
      slug: site.slug,
      published: publish ?? site.published ?? false,
      title: site.title || null,
      tagline: site.tagline || null,
      description: site.description || null,
      hero_url: site.hero_url || null,
      contact_email: site.contact_email || null,
      contact_phone: site.contact_phone || null,
    }
    const { error } = await supabase.from('websites').upsert(payload)
    if (error) return setMsg(error.code === '23505' ? `${t('site.slug')} : déjà pris` : error.message)
    setMsg(t('acc.saved'))
    load()
  }

  async function upload(file: File) {
    if (!property) return
    setUploading(true)
    const path = `${property.id}/hero-${Date.now()}.${file.name.split('.').pop() ?? 'jpg'}`
    const { error } = await supabase.storage.from('site-assets').upload(path, file, { upsert: true })
    setUploading(false)
    if (error) return setMsg(error.message)
    const { data } = supabase.storage.from('site-assets').getPublicUrl(path)
    setSite({ ...site, hero_url: data.publicUrl })
  }

  const url = `${window.location.origin}/site/${site.slug}`
  const set = <K extends keyof Website>(k: K, v: Website[K]) => setSite({ ...site, [k]: v })

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('site.title')}
        subtitle={t('site.subtitle')}
        actions={
          <div className="flex items-center gap-2">
            <span className={`chip ${site.published ? 'bg-zellige-50 text-zellige-700 ring-zellige-50' : 'bg-sand-100 text-stone-600 ring-sand-200'}`}>
              {site.published ? t('site.published') : t('site.draft')}
            </span>
            {exists && site.published && (
              <a className="btn-ghost" href={url} target="_blank" rel="noreferrer">
                ↗ {t('site.open')}
              </a>
            )}
            <button className="btn-brand" onClick={() => save(!site.published)}>
              {site.published ? t('site.unpublish') : t('site.publish')}
            </button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <form
          className="card space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            save()
          }}
        >
          <div>
            <label className="label">{t('site.slug')}</label>
            <div className="flex items-center rounded-xl border border-sand-200 bg-sand-50 ps-3 text-sm text-stone-500" dir="ltr">
              {window.location.host}/site/
              <input
                className="input ms-1 rounded-s-none border-0"
                required
                pattern="[a-z0-9][a-z0-9\-]{2,39}"
                value={site.slug ?? ''}
                onChange={(e) => set('slug', slugify(e.target.value))}
              />
            </div>
            <p className="mt-1 text-xs text-stone-400">{t('site.slugHelp')}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">{t('site.siteTitle')}</label>
              <input className="input" value={site.title ?? ''} onChange={(e) => set('title', e.target.value)} />
            </div>
            <div>
              <label className="label">{t('site.tagline')}</label>
              <input className="input" value={site.tagline ?? ''} onChange={(e) => set('tagline', e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label">{t('site.description')}</label>
            <textarea className="input min-h-32" value={site.description ?? ''} onChange={(e) => set('description', e.target.value)} />
          </div>
          <div>
            <label className="label">{t('site.hero')}</label>
            <div className="flex items-center gap-3">
              {site.hero_url && <img src={site.hero_url} alt="" className="h-16 w-24 rounded-lg object-cover" />}
              <label className="btn-ghost cursor-pointer">
                {uploading ? t('common.loading') : t('site.upload')}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              </label>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">{t('site.email')}</label>
              <input className="input" type="email" dir="ltr" value={site.contact_email ?? ''} onChange={(e) => set('contact_email', e.target.value)} />
            </div>
            <div>
              <label className="label">{t('site.phone')}</label>
              <input className="input" dir="ltr" value={site.contact_phone ?? ''} onChange={(e) => set('contact_phone', e.target.value)} />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button className="btn-primary">{t('site.save')}</button>
            {msg && <span className="text-sm text-zellige-700">{msg}</span>}
          </div>
          <p className="text-xs text-stone-400">{t('site.pendingNote')}</p>
        </form>

        {/* Aperçu */}
        <div className="overflow-hidden rounded-2xl border border-sand-200 bg-white shadow-sm">
          <div className="relative h-44 bg-ink">
            {site.hero_url && <img src={site.hero_url} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
            <div className="absolute bottom-4 start-4 text-white">
              <div className="font-display text-2xl font-semibold">{site.title || property?.name}</div>
              <div className="text-sm opacity-90">{site.tagline}</div>
            </div>
          </div>
          <div className="space-y-2 p-4">
            <p className="line-clamp-3 text-sm text-stone-600">{site.description}</p>
            {rooms.slice(0, 4).map((r) => (
              <div key={r.id} className="flex justify-between rounded-lg bg-sand-50 px-3 py-2 text-xs">
                <span>{r.name}</span>
                <span className="text-stone-500">
                  {t('site.from')} {Number(r.base_price_mad)} MAD
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
