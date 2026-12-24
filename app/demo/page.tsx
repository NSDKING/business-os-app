"use client";
import { useEffect, useState } from "react";
import { enterDemo } from "@/lib/demo";

export default function Demo() {
  const [err, setErr] = useState("");
  useEffect(() => {
    (async () => {
      const q = new URLSearchParams(window.location.search);
      const e = await enterDemo(q.get("d") === "tv" ? "tv" : "farm");
      if (e) return setErr(e);
      window.location.href = q.get("vue") === "employe" ? "/?vue=employe" : "/";
    })();
  }, []);
  return (
    <div className="shell"><div className="top">Business OS</div>
      <div className="body"><div className="card">
        <h3>Bienvenue</h3>
        <p className="muted">{err || "Ouverture de la démo…"}</p>
      </div></div>
    </div>
  );
}
