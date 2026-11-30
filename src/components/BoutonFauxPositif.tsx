"use client";

import { useEffect, useRef, useState } from "react";
import { IconeCroix } from "@/components/Icone";
import { BoutonSoumission } from "@/components/BoutonSoumission";
import { boutonEncadre } from "@/lib/ui";

// Meme logique d'armement en deux temps que BoutonSupprimer, mais pour une
// action reversible (le controle reste visible et annulable depuis la liste
// des faux positifs) : pas de rouge, pas d'icone de corbeille.
export function BoutonFauxPositif() {
  const [arme, setArme] = useState(false);
  const zone = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!arme) return;
    function dehors(e: PointerEvent) {
      if (zone.current && !zone.current.contains(e.target as Node)) setArme(false);
    }
    function echap(e: KeyboardEvent) {
      if (e.key === "Escape") setArme(false);
    }
    document.addEventListener("pointerdown", dehors);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("pointerdown", dehors);
      document.removeEventListener("keydown", echap);
    };
  }, [arme]);

  if (!arme) {
    return (
      <button type="button" onClick={() => setArme(true)} className={boutonEncadre + " text-xs"}>
        <IconeCroix className="text-[0.7em]" />
        Faux positif
      </button>
    );
  }

  return (
    <span ref={zone} className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-body text-xs font-bold uppercase tracking-wide text-ink-soft">
        Ne reviendra plus, même après synchro ?
      </span>
      <BoutonSoumission texteChargement="…" className={boutonEncadre + " text-xs"}>
        Confirmer
      </BoutonSoumission>
      <button
        type="button"
        onClick={() => setArme(false)}
        className="font-body text-xs font-bold text-ink-soft underline decoration-1 underline-offset-4 hover:text-ink"
      >
        Annuler
      </button>
    </span>
  );
}
