import type { ReactNode } from 'react'

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end gap-3">
      <div className="me-auto">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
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
    <div className={`rounded-2xl border p-5 ${styles}`}>
      <div className={`text-[13px] font-bold tracking-[0.08em] uppercase ${tone === 'dark' ? 'text-sand-100' : 'text-ink'}`}>{label}</div>
      <div className={`mt-2 font-display text-3xl font-semibold tabular-nums ${tone === 'danger' ? 'text-red-700' : ''}`}>{value}</div>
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
          className={`rounded-lg px-3 py-1.5 transition ${value === o.value ? 'bg-white font-medium text-ink shadow-sm' : 'text-stone-500 hover:text-ink'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
