/** Télécharge un tableau en CSV (séparateur ; pour Excel FR) */
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? '' : String(v)
    return /[;"\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

/** Parse un relevé : date ; libellé ; montant. Accepte , ou ; et les montants "1 234,50" */
export function parseStatement(text: string): { date: string; label: string; amount: number }[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return []
  const sep = (lines[0].match(/;/g)?.length ?? 0) >= (lines[0].match(/,/g)?.length ?? 0) ? ';' : ','
  const out: { date: string; label: string; amount: number }[] = []
  for (const line of lines) {
    const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''))
    if (cols.length < 3) continue
    const date = parseDate(cols[0])
    const amount = parseAmount(cols[cols.length - 1])
    if (!date || amount == null) continue // en-tête ou ligne invalide
    out.push({ date, label: cols.slice(1, -1).join(' ').slice(0, 200) || '—', amount })
  }
  return out
}

function parseDate(s: string): string | null {
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  return null
}

function parseAmount(s: string): number | null {
  const clean = s.replace(/\s|MAD|DH/gi, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')
  const n = Number(clean)
  return Number.isFinite(n) && clean !== '' ? n : null
}
