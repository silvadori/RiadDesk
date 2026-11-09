import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { PageHeader, Segmented } from '../components/PageHeader'
import { ProGate } from '../components/ProGate'
import { useApp } from '../lib/AppContext'
import { Expenses } from './accounting/Expenses'
import { Extras } from './accounting/Extras'
import { Invoices } from './accounting/Invoices'
import { Legal } from './accounting/Legal'
import { Reconcile } from './accounting/Reconcile'
import { Zoho } from './accounting/Zoho'

const TABS = ['invoices', 'extras', 'expenses', 'reconcile', 'legal', 'zoho'] as const
type Tab = (typeof TABS)[number]

export function Accounting() {
  const { t } = useTranslation()
  const { property } = useApp()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.includes(params.get('tab') as Tab) ? params.get('tab') : 'invoices') as Tab

  return (
    <div>
      <PageHeader title={t('acc.title')} subtitle={property?.name} />
      <div className="mb-5 overflow-x-auto">
        <Segmented value={tab} onChange={(v) => setParams({ tab: v })} options={TABS.map((x) => ({ value: x, label: t(`acc.${x}`) }))} />
      </div>
      {tab === 'invoices' && <Invoices />}
      {tab === 'extras' && <Extras />}
      {tab === 'expenses' && <Expenses />}
      {tab === 'reconcile' && (
        <ProGate feature="reconcile">
          <Reconcile />
        </ProGate>
      )}
      {tab === 'legal' && <Legal />}
      {tab === 'zoho' && (
        <ProGate feature="zoho">
          <Zoho />
        </ProGate>
      )}
    </div>
  )
}
