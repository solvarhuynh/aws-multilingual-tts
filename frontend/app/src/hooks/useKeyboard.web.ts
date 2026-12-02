import { useEffect, useState } from 'react';

export function useKeyboardState() {
  const [state, setState] = useState({ visible: false, height: 0 });
  useEffect(() => {
    // Safari only exposes the keyboard's visible viewport on the outer page.
    let host: Window = window;
    try { if (window.parent.location.origin === location.origin) host = window.parent; } catch { /* Standalone or cross-origin embed. */ }
    const viewport = host.visualViewport;
    let fullHeight = host.innerHeight;
    let frame = 0;
    const update = () => {
      const field = document.activeElement;
      const editing = field instanceof HTMLElement && (field.matches('input:not([type=range]):not([type=checkbox]), textarea') || field.isContentEditable);
      if (!editing) fullHeight = host.innerHeight;
      const inset = editing && (!viewport || viewport.scale === 1) ? fullHeight - (viewport?.height ?? host.innerHeight) : 0;
      const height = inset > 120 ? Math.round(inset) : 0;
      setState(previous => previous.height === height ? previous : { visible: height > 0, height });
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
    host.addEventListener('resize', schedule);
    viewport?.addEventListener('resize', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      host.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
    };
  }, []);
  return state;
}
