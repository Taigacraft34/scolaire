import { describe, expect, it } from "vitest";
import { ajouterJours, cleJourValide, debutJourFuseau, jourSemaineCle, partiesFuseau } from "./fuseau";

describe("debutJourFuseau", () => {
  it("donne le minuit local en hiver et en été (Europe/Paris)", () => {
    expect(debutJourFuseau("2026-01-15", "Europe/Paris").toISOString()).toBe("2026-01-14T23:00:00.000Z");
    expect(debutJourFuseau("2026-07-01", "Europe/Paris").toISOString()).toBe("2026-06-30T22:00:00.000Z");
  });

  it("gère les jours de changement d'heure", () => {
    // Passage à l'heure d'été le 29 mars 2026, à l'heure d'hiver le 25 octobre 2026.
    expect(debutJourFuseau("2026-03-29", "Europe/Paris").toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(debutJourFuseau("2026-03-30", "Europe/Paris").toISOString()).toBe("2026-03-29T22:00:00.000Z");
    expect(debutJourFuseau("2026-10-25", "Europe/Paris").toISOString()).toBe("2026-10-24T22:00:00.000Z");
    expect(debutJourFuseau("2026-10-26", "Europe/Paris").toISOString()).toBe("2026-10-25T23:00:00.000Z");
  });

  it("fonctionne pour d'autres fuseaux", () => {
    expect(debutJourFuseau("2026-01-15", "America/New_York").toISOString()).toBe("2026-01-15T05:00:00.000Z");
    expect(debutJourFuseau("2026-01-15", "UTC").toISOString()).toBe("2026-01-15T00:00:00.000Z");
  });

  it("est cohérent avec partiesFuseau", () => {
    const debut = debutJourFuseau("2026-11-30", "Europe/Paris");
    expect(partiesFuseau(debut, "Europe/Paris")).toMatchObject({ cleJour: "2026-11-30", label: "00:00" });
    expect(partiesFuseau(new Date(debut.getTime() - 1000), "Europe/Paris").cleJour).toBe("2026-11-29");
  });
});

describe("outils de jour", () => {
  it("valide les jours du calendrier", () => {
    expect(cleJourValide("2026-02-28")).toBe(true);
    expect(cleJourValide("2026-02-29")).toBe(false);
    expect(cleJourValide("2028-02-29")).toBe(true);
    expect(cleJourValide("2026-13-01")).toBe(false);
    expect(cleJourValide("2026-1-01")).toBe(false);
    expect(cleJourValide("demain")).toBe(false);
  });

  it("ajoute des jours en changeant de mois et d'année", () => {
    expect(ajouterJours("2026-11-30", 1)).toBe("2026-12-01");
    expect(ajouterJours("2026-12-31", 1)).toBe("2027-01-01");
    expect(ajouterJours("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("numérote les jours de la semaine de 1 (lundi) à 7 (dimanche)", () => {
    expect(jourSemaineCle("2026-11-30")).toBe(1);
    expect(jourSemaineCle("2026-12-05")).toBe(6);
    expect(jourSemaineCle("2026-12-06")).toBe(7);
  });
});
