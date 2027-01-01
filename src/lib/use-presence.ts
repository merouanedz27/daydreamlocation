import { useEffect, useRef } from "react";

/** Sans un geste pendant ce temps, le téléphone a sans doute changé de main. */
const IDLE_MS = 30 * 60_000;
/** Le dernier geste est noté côté serveur au plus à ce rythme. */
const PING_MS = 5 * 60_000;
const LAST_USE_KEY = "dd.lastUse";

function readLastUse(): number {
  try {
    return Number(localStorage.getItem(LAST_USE_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Note un geste sur ce téléphone. Aussi appelé à la connexion. */
export function markUse(): void {
  try {
    localStorage.setItem(LAST_USE_KEY, String(Date.now()));
  } catch {
    /* stockage bloqué : la question « Qui travaille ? » ne s'ouvrira pas seule */
  }
}

/**
 * Suit les GESTES (pas les rafraîchissements automatiques) :
 *   - après 30 minutes sans geste, `onIdle` — si `askAfterIdle` ;
 *   - sinon, l'activité du jour est notée pour la personne connectée.
 *
 * Tant que la question est à l'écran (`asking`), rien n'est noté : le premier
 * toucher du matin n'est pas celui de la personne d'hier.
 */
export function usePresence({
  askAfterIdle,
  asking,
  onIdle,
}: {
  askAfterIdle: boolean;
  asking: boolean;
  onIdle: () => void;
}) {
  const latest = useRef({ askAfterIdle, asking, onIdle });
  useEffect(() => {
    latest.current = { askAfterIdle, asking, onIdle };
  });

  useEffect(() => {
    let lastPing = 0;

    /** Vrai si la question vient d'être posée. */
    function askIfIdle(): boolean {
      const { askAfterIdle, asking, onIdle } = latest.current;
      const last = readLastUse();
      if (!askAfterIdle || asking || !last || Date.now() - last < IDLE_MS) return false;
      // Posée une fois : la fermer, c'est répondre « toujours moi ».
      markUse();
      onIdle();
      return true;
    }

    function onGesture() {
      if (askIfIdle()) return;
      markUse();
      const now = Date.now();
      if (latest.current.asking || now - lastPing < PING_MS || !navigator.onLine) return;
      lastPing = now;
      fetch("/api/activity", { method: "POST", keepalive: true }).catch(() => {
        lastPing = 0;
      });
    }

    function onVisible() {
      if (document.visibilityState === "visible") askIfIdle();
    }

    onVisible();
    const timer = window.setInterval(onVisible, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pointerdown", onGesture, { capture: true, passive: true });
    window.addEventListener("keydown", onGesture, { capture: true });
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", onGesture, { capture: true });
      window.removeEventListener("keydown", onGesture, { capture: true });
    };
  }, []);
}
