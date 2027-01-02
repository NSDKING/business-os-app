// The phone's Back button closes what is open (photo, menu, conversation) instead of leaving the app (P-048).
import { useEffect, useRef } from "react";

const stack: (() => void)[] = []; let skip = 0, listening = false;

function pushBack(close: () => void) {
  if (!listening) { listening = true; window.addEventListener("popstate", () => { if (skip > 0) { skip--; return; } stack.pop()?.(); }); }
  stack.push(close); history.pushState({ ...history.state, bos: stack.length }, "");
  return () => { const i = stack.indexOf(close); if (i < 0) return; stack.splice(i, 1); skip++; history.back(); };
}

export function useBack(active: boolean, onBack: () => void) {
  const f = useRef(onBack);
  useEffect(() => { f.current = onBack; });
  useEffect(() => { if (active) return pushBack(() => f.current()); }, [active]);
}
