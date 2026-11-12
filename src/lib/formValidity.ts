// Lecteurs d'écran : aria-invalid suit l'état visuel :user-invalid des champs (rouge après interaction).
// Firefox et Safari annoncent un champ obligatoire vide comme invalide dès l'ouverture ; Chrome ne
// l'annonce pas après interaction sans aria-invalid="true". On aligne donc les deux sur ce qui est affiché.

const flagged = new WeakSet<Element>()

function sync(el: EventTarget | null) {
  if (!(el instanceof HTMLElement) || !el.matches('input, select, textarea')) return
  if (el.matches(':user-invalid')) {
    el.setAttribute('aria-invalid', 'true')
    flagged.add(el)
  } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
    // un aria-invalid="true" posé ailleurs (vérification serveur) n'est pas retiré
    el.setAttribute('aria-invalid', 'false')
    flagged.delete(el)
  }
}

// quitter un champ : afficher l'erreur ; corriger en tapant : la retirer
document.addEventListener('blur', (e) => sync(e.target), true)
document.addEventListener('change', (e) => sync(e.target), true)
document.addEventListener('input', (e) => (e.target as Element | null)?.hasAttribute?.('aria-invalid') && sync(e.target))
// envoi refusé : le navigateur déclenche « invalid » sur chaque champ en défaut (ne remonte pas)
document.addEventListener('invalid', (e) => sync(e.target), true)
// réinitialisation : :user-invalid est effacé après l'événement
document.addEventListener(
  'reset',
  (e) => setTimeout(() => [...((e.target as HTMLFormElement).elements ?? [])].forEach(sync)),
  true,
)
