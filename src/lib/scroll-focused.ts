import type { FocusEvent } from "react";

/**
 * À poser en `onFocus` sur la zone défilante d'un tiroir qui contient des
 * champs (le focus remonte des champs jusqu'à elle).
 *
 * Le clavier du téléphone met ~300 ms à s'ouvrir ; une fois là, on ramène le
 * champ touché au milieu de la zone visible du tiroir. À utiliser avec
 * `repositionInputs={false}` sur le `<Drawer>` : sinon vaul redimensionne le
 * tiroir à chaque mouvement du clavier, en même temps que le navigateur fait
 * défiler — le champ saute hors de vue.
 */
export function scrollFocusedIntoView(event: FocusEvent<HTMLElement>) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  window.setTimeout(() => {
    if (document.activeElement !== target) return;
    target.scrollIntoView({ block: "center", behavior: "smooth" });
  }, 300);
}
