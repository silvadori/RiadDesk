/** Stock et achats : linge, produits d'accueil, ménage, petit-déjeuner */

export const STOCK_CATEGORIES = ['linen', 'amenities', 'cleaning', 'breakfast', 'kitchen', 'other'] as const
export type StockCategory = (typeof STOCK_CATEGORIES)[number]
export const STOCK_ICON: Record<StockCategory, string> = { linen: '🛏️', amenities: '🧴', cleaning: '🧽', breakfast: '🥐', kitchen: '🍳', other: '📦' }

export const UNITS = ['piece', 'kg', 'l', 'pack', 'box', 'roll', 'bottle'] as const
export type Unit = (typeof UNITS)[number]

export interface StockItem {
  id: string
  property_id: string
  name: string
  category: StockCategory
  unit: Unit
  quantity: number
  min_quantity: number
  target_quantity: number | null
  unit_cost_mad: number | null
  supplier: string | null
  active: boolean
}

export interface StockMovement {
  id: string
  item_id: string
  kind: 'in' | 'out' | 'count'
  quantity: number
  unit_cost_mad: number | null
  note: string | null
  created_at: string
}

export type StockLevel = 'out' | 'low' | 'ok'
export function stockLevel(i: Pick<StockItem, 'quantity' | 'min_quantity'>): StockLevel {
  if (Number(i.quantity) <= 0) return 'out'
  if (Number(i.quantity) <= Number(i.min_quantity)) return 'low'
  return 'ok'
}

/** Quantité à acheter : jusqu'au stock idéal (ou deux fois le seuil à défaut) */
export function toBuy(i: StockItem) {
  const target = i.target_quantity != null ? Number(i.target_quantity) : Number(i.min_quantity) * 2
  return Math.max(0, Math.ceil(target - Number(i.quantity)))
}

/** Nombre sans décimales inutiles */
export const qty = (n: number | string) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 })

/** Photo réaliste par article du stock conseillé (public/stock/<slug>.jpg) */
export const STOCK_IMAGE: Record<string, string> = {
  "Draps housses": 'draps-housses',
  "Fitted sheets": 'draps-housses',
  "أغطية السرير المطاطية": 'draps-housses',
  "Housses de couette": 'housses-couette',
  "Duvet covers": 'housses-couette',
  "أغطية اللحاف": 'housses-couette',
  "Serviettes de bain": 'serviettes-bain',
  "Bath towels": 'serviettes-bain',
  "مناشف الحمام": 'serviettes-bain',
  "Serviettes de toilette": 'serviettes-toilette',
  "Hand towels": 'serviettes-toilette',
  "مناشف اليد": 'serviettes-toilette',
  "Tapis de bain": 'tapis-bain',
  "Bath mats": 'tapis-bain',
  "سجاد الحمام": 'tapis-bain',
  "Savons": 'savons',
  "Soaps": 'savons',
  "صابون": 'savons',
  "Shampoing": 'shampoing',
  "Shampoo": 'shampoing',
  "شامبو": 'shampoing',
  "Gel douche": 'gel-douche',
  "Shower gel": 'gel-douche',
  "جل الاستحمام": 'gel-douche',
  "Papier toilette": 'papier-toilette',
  "Toilet paper": 'papier-toilette',
  "ورق المرحاض": 'papier-toilette',
  "Liquide vaisselle": 'liquide-vaisselle',
  "Dish soap": 'liquide-vaisselle',
  "سائل الأواني": 'liquide-vaisselle',
  "Eau de Javel": 'eau-javel',
  "Bleach": 'eau-javel',
  "ماء جافيل": 'eau-javel',
  "Produit sols": 'produit-sols',
  "Floor cleaner": 'produit-sols',
  "منظف الأرضيات": 'produit-sols',
  "Sacs poubelle": 'sacs-poubelle',
  "Bin bags": 'sacs-poubelle',
  "أكياس القمامة": 'sacs-poubelle',
  "Lessive": 'lessive',
  "Laundry detergent": 'lessive',
  "مسحوق الغسيل": 'lessive',
  "Café": 'cafe',
  "Coffee": 'cafe',
  "قهوة": 'cafe',
  "Thé vert": 'the-vert',
  "Green tea": 'the-vert',
  "أتاي": 'the-vert',
  "Sucre": 'sucre',
  "Sugar": 'sucre',
  "سكر": 'sucre',
  "Lait": 'lait',
  "Milk": 'lait',
  "حليب": 'lait',
  "Confitures": 'confitures',
  "Jams": 'confitures',
  "مربى": 'confitures',
  "Miel": 'miel',
  "Honey": 'miel',
  "عسل": 'miel',
  "Farine (msemen, baghrir)": 'farine',
  "Flour (msemen, baghrir)": 'farine',
  "دقيق (مسمن، بغرير)": 'farine',
}

  "Taies d’oreiller": 'taies-oreiller',
  "Pillowcases": 'taies-oreiller',
  "أغطية الوسائد": 'taies-oreiller',
  "Bouteilles d’eau": 'bouteilles-eau',
  "Water bottles": 'bouteilles-eau',
  "قنينات الماء": 'bouteilles-eau',
  "Huile d’olive": 'huile-olive',
  "Olive oil": 'huile-olive',
  "زيت الزيتون": 'huile-olive',
}

export function stockImage(name: string): string | null {
  const slug = STOCK_IMAGE[name.trim()]
  return slug ? `/stock/${slug}.jpg` : null
}

/** Stock conseillé pour un riad (seuil / stock idéal) */
export const SUGGESTED_STOCK: { name: Record<string, string>; category: StockCategory; unit: Unit; min: number; target: number }[] = [
  { name: { fr: 'Draps housses', en: 'Fitted sheets', ar: 'أغطية السرير المطاطية' }, category: 'linen', unit: 'piece', min: 10, target: 24 },
  { name: { fr: 'Housses de couette', en: 'Duvet covers', ar: 'أغطية اللحاف' }, category: 'linen', unit: 'piece', min: 8, target: 20 },
  { name: { fr: 'Taies d’oreiller', en: 'Pillowcases', ar: 'أغطية الوسائد' }, category: 'linen', unit: 'piece', min: 16, target: 40 },
  { name: { fr: 'Serviettes de bain', en: 'Bath towels', ar: 'مناشف الحمام' }, category: 'linen', unit: 'piece', min: 16, target: 40 },
  { name: { fr: 'Serviettes de toilette', en: 'Hand towels', ar: 'مناشف اليد' }, category: 'linen', unit: 'piece', min: 16, target: 40 },
  { name: { fr: 'Tapis de bain', en: 'Bath mats', ar: 'سجاد الحمام' }, category: 'linen', unit: 'piece', min: 8, target: 16 },
  { name: { fr: 'Savons', en: 'Soaps', ar: 'صابون' }, category: 'amenities', unit: 'piece', min: 20, target: 60 },
  { name: { fr: 'Shampoing', en: 'Shampoo', ar: 'شامبو' }, category: 'amenities', unit: 'bottle', min: 20, target: 60 },
  { name: { fr: 'Gel douche', en: 'Shower gel', ar: 'جل الاستحمام' }, category: 'amenities', unit: 'bottle', min: 20, target: 60 },
  { name: { fr: 'Papier toilette', en: 'Toilet paper', ar: 'ورق المرحاض' }, category: 'amenities', unit: 'roll', min: 24, target: 72 },
  { name: { fr: 'Bouteilles d’eau', en: 'Water bottles', ar: 'قنينات الماء' }, category: 'amenities', unit: 'bottle', min: 24, target: 72 },
  { name: { fr: 'Liquide vaisselle', en: 'Dish soap', ar: 'سائل الأواني' }, category: 'cleaning', unit: 'bottle', min: 2, target: 6 },
  { name: { fr: 'Eau de Javel', en: 'Bleach', ar: 'ماء جافيل' }, category: 'cleaning', unit: 'l', min: 3, target: 10 },
  { name: { fr: 'Produit sols', en: 'Floor cleaner', ar: 'منظف الأرضيات' }, category: 'cleaning', unit: 'l', min: 3, target: 10 },
  { name: { fr: 'Sacs poubelle', en: 'Bin bags', ar: 'أكياس القمامة' }, category: 'cleaning', unit: 'roll', min: 3, target: 10 },
  { name: { fr: 'Lessive', en: 'Laundry detergent', ar: 'مسحوق الغسيل' }, category: 'cleaning', unit: 'kg', min: 3, target: 10 },
  { name: { fr: 'Café', en: 'Coffee', ar: 'قهوة' }, category: 'breakfast', unit: 'kg', min: 1, target: 4 },
  { name: { fr: 'Thé vert', en: 'Green tea', ar: 'أتاي' }, category: 'breakfast', unit: 'box', min: 2, target: 6 },
  { name: { fr: 'Sucre', en: 'Sugar', ar: 'سكر' }, category: 'breakfast', unit: 'kg', min: 2, target: 8 },
  { name: { fr: 'Lait', en: 'Milk', ar: 'حليب' }, category: 'breakfast', unit: 'l', min: 4, target: 12 },
  { name: { fr: 'Confitures', en: 'Jams', ar: 'مربى' }, category: 'breakfast', unit: 'piece', min: 4, target: 12 },
  { name: { fr: 'Miel', en: 'Honey', ar: 'عسل' }, category: 'breakfast', unit: 'kg', min: 1, target: 3 },
  { name: { fr: 'Huile d’olive', en: 'Olive oil', ar: 'زيت الزيتون' }, category: 'breakfast', unit: 'l', min: 1, target: 5 },
  { name: { fr: 'Farine (msemen, baghrir)', en: 'Flour (msemen, baghrir)', ar: 'دقيق (مسمن، بغرير)' }, category: 'breakfast', unit: 'kg', min: 3, target: 10 },
]
