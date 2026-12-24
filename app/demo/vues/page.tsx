"use client";
// One link to show both sides of the app (P-040): what an employee sees and what the owner sees, live on the fictional farm.
import { useEffect, useState } from "react";
import { enterDemo } from "@/lib/demo";

type View = "worker" | "both" | "owner";
const SAY: Record<View, string> = {
  worker: "L’employé envoie la photo de sa fiche ou un message vocal. C’est tout ce qu’il a à faire.",
  owner: "Le patron vérifie les fiches, puis suit la production, le stock, les ventes et l’argent.",
  both: "Envoyez une photo de fiche à gauche. Quelques instants après, elle est à droite, dans « À vérifier ».",
};

export default function DemoViews() {
  const [state, setState] = useState<"opening" | "ready" | "failed">("opening"); const [err, setErr] = useState("");
  const [view, setView] = useState<View>("worker");
  useEffect(() => {
    (async () => {
      const e = await enterDemo("farm");
      if (e) { setErr(e); return setState("failed"); }
      if (window.innerWidth >= 1000) setView("both");
      setState("ready");
    })();
  }, []);
  return (<div className="dv">
    <header className="dv-top">
      <b className="dv-name">Business OS <span>Démonstration, données fictives</span></b>
      <div className="dv-pick" role="group" aria-label="Choisir la vue">
        {([["worker", "Vue employé"], ["both", "Les deux"], ["owner", "Vue patron"]] as const).map(([k, t]) =>
          <button key={k} className={(view === k ? "on" : "") + (k === "both" ? " dv-wide" : "")} aria-pressed={view === k} onClick={() => setView(k)}>{t}</button>)}
      </div>
      <p>{SAY[view]}</p>
    </header>
    {state !== "ready" ? <div className="dv-wait" role="status">{state === "failed" ? err : "Ouverture de la démo…"}</div>
      : <main className={"dv-main " + view}>
        {/* Both stay loaded, so switching is instant and nothing typed is lost. */}
        <section className="dv-w" aria-hidden={view === "owner"} inert={view === "owner"}><h2>Employé</h2><iframe src="/?vue=employe" title="Vue employé" allow="camera; microphone" /></section>
        <section className="dv-o" aria-hidden={view === "worker"} inert={view === "worker"}><h2>Patron</h2><iframe src="/" title="Vue patron" allow="camera; microphone" /></section>
      </main>}
  </div>);
}
