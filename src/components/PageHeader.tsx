import type { ReactNode } from 'react'

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end gap-3 md:mb-6">
      <div className="me-auto min-w-0">
        <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-stone-500">{subtitle}</div>}
      </div>
      {actions}
    </div>
  )
}

export function Kpi({ label, value, hint, tone = 'default' }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'default' | 'dark' | 'danger' }) {
  const styles = {
    default: 'bg-white border-sand-200/70',
    dark: 'bg-ink text-white border-ink',
    danger: 'bg-white border-sand-200/70',
  }[tone]
  return (
    <div className={`min-w-0 rounded-2xl border p-4 md:p-5 ${styles}`}>
      <div className={`text-[13px] font-bold tracking-[0.08em] uppercase ${tone === 'dark' ? 'text-sand-100' : 'text-ink'}`}>{label}</div>
      <div className={`mt-2 font-display text-2xl font-semibold tabular-nums md:text-3xl ${tone === 'danger' ? 'text-red-700' : ''}`}>{value}</div>
      {hint && <div className={`mt-1 text-xs ${tone === 'dark' ? 'text-stone-400' : 'text-stone-500'}`}>{hint}</div>}
    </div>
  )
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`shrink-0 rounded-lg px-3 py-1.5 transition ${value === o.value ? 'bg-white font-medium text-ink shadow-sm' : 'text-stone-500 hover:text-ink'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Onglets d'une page (style « tabs » de index.css : onglet ouvert en vert, les autres en blanc) */
export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)} className="tab">
          {o.label}
        </button>
      ))}
    </div>
  )
}
