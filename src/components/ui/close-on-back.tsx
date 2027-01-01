"use client"

import * as React from "react"

type Watcher = { onclose: (() => void) | null; destroy: () => void }

/**
 * Le bouton (ou geste) « Retour » du téléphone ferme le tiroir ouvert, au lieu
 * de changer de page derrière lui.
 *
 * `CloseWatcher` (Chrome, Android) et non une fausse entrée d'historique :
 * celle-ci se battrait avec le routeur de Next quand un lien ferme le tiroir
 * ET navigue. Là où il n'existe pas (iPhone, sans bouton Retour), rien ne change.
 *
 * `children` : le bouton « fermer » de la primitive, caché. Passer par lui
 * garde les règles de chaque tiroir — un envoi en cours refuse de se fermer.
 */
export function CloseOnBack({
  closeRef,
  children,
}: {
  closeRef: React.RefObject<HTMLButtonElement | null>
  children: React.ReactNode
}) {
  React.useEffect(() => {
    const Ctor = (window as unknown as { CloseWatcher?: new () => Watcher })
      .CloseWatcher
    if (!Ctor) return
    let watcher: Watcher | null = null
    const watch = () => {
      watcher = new Ctor()
      // Un `CloseWatcher` ne sert qu'une fois : on en repose un, au cas où le
      // tiroir refuse de se fermer.
      watcher.onclose = () => {
        watch()
        closeRef.current?.click()
      }
    }
    watch()
    return () => watcher?.destroy()
  }, [closeRef])

  return children
}
