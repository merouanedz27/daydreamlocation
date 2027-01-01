import { useEffect, useRef } from "react";

const HOLD_MS = 500;
/** Au-delà, le doigt fait défiler la page : ce n'est plus un appui. */
const MOVE_PX = 10;

/**
 * Appui long sur un bouton qui a déjà un rôle au toucher simple.
 *
 * Le clic que le navigateur envoie quand le doigt se relève est arrêté en phase
 * de CAPTURE : sinon le tiroir du toucher simple s'ouvrirait par-dessus. Le
 * drapeau se remet à zéro au prochain appui, au cas où ce clic n'arrive jamais.
 */
export function useLongPress(onLongPress: () => void) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef({ x: 0, y: 0 });
  const fired = useRef(false);

  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);

  return {
    onPointerDown(e: React.PointerEvent) {
      fired.current = false;
      cancel();
      if (e.button !== 0) return;
      start.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(() => {
        fired.current = true;
        onLongPress();
      }, HOLD_MS);
    },
    onPointerMove(e: React.PointerEvent) {
      const { x, y } = start.current;
      if (Math.hypot(e.clientX - x, e.clientY - y) > MOVE_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onClickCapture(e: React.MouseEvent) {
      if (!fired.current) return;
      fired.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    // Android ouvre son menu contextuel sur un appui long.
    onContextMenu(e: React.MouseEvent) {
      e.preventDefault();
    },
  };
}
