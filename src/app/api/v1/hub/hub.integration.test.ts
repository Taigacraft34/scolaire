import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { creerMatiere, creerUtilisateur, viderBase } from "../../../../../tests/donnees";
import { GET as getEtat } from "./etat/route";
import { GET as getDevoirs } from "./devoirs/route";
import { GET as getControles } from "./controles/route";
import { GET as getSeances } from "./seances/route";
import { GET as getRappels } from "./rappels/route";

const JETON = "jeton-de-service-des-tests-d-integration";
// Lundi 30 novembre 2026, 11 h à Paris.
const MAINTENANT = new Date("2026-11-30T10:00:00.000Z");

type Route = (request: NextRequest) => Promise<Response>;

function appeler(
  route: Route,
  chemin: string,
  options: { sub?: string | null; jeton?: string | null; entetes?: Record<string, string> } = {},
) {
  const entetes: Record<string, string> = { ...options.entetes };
  const jeton = options.jeton === undefined ? JETON : options.jeton;
  if (jeton !== null) entetes.authorization = `Bearer ${jeton}`;
  if (options.sub) entetes["x-zitadel-sub"] = options.sub;
  return route(new NextRequest(`http://127.0.0.1:4500/api/v1/hub/${chemin}`, { headers: entetes }));
}

async function lire(route: Route, chemin: string, sub: string) {
  const reponse = await appeler(route, chemin, { sub });
  expect(reponse.status).toBe(200);
  return reponse.json();
}

beforeAll(() => {
  vi.useFakeTimers({ now: MAINTENANT, toFake: ["Date"] });
});

afterAll(async () => {
  vi.useRealTimers();
  await prisma.$disconnect();
});

beforeEach(async () => {
  process.env.HUB_SERVICE_TOKEN = JETON;
  await viderBase();
});

afterEach(() => {
  delete process.env.HUB_SERVICE_TOKEN;
});

describe("authentification de l'API Hub", () => {
  it("répond 404 si la fonction n'est pas configurée", async () => {
    const a = await creerUtilisateur();
    delete process.env.HUB_SERVICE_TOKEN;
    const reponse = await appeler(getEtat, "etat", { sub: a.zitadelSub });
    expect(reponse.status).toBe(404);
    expect(await reponse.json()).toEqual({ error: "not_found" });
  });

  it("répond 404 à une requête venue du tunnel Cloudflare, même avec le bon jeton", async () => {
    const a = await creerUtilisateur();
    const reponse = await appeler(getEtat, "etat", { sub: a.zitadelSub, entetes: { "cf-connecting-ip": "203.0.113.5" } });
    expect(reponse.status).toBe(404);
  });

  it("refuse un jeton absent ou faux", async () => {
    const a = await creerUtilisateur();
    expect((await appeler(getEtat, "etat", { sub: a.zitadelSub, jeton: null })).status).toBe(401);
    const reponse = await appeler(getEtat, "etat", { sub: a.zitadelSub, jeton: "mauvais" });
    expect(reponse.status).toBe(401);
    expect(await reponse.json()).toEqual({ error: "unauthorized" });
  });

  it("exige l'identifiant ZITADEL", async () => {
    const reponse = await appeler(getEtat, "etat", { sub: null });
    expect(reponse.status).toBe(400);
    expect(await reponse.json()).toEqual({ error: "invalid_request" });
  });

  it("répond no_scolaire_account sans jamais créer de compte", async () => {
    const reponse = await appeler(getEtat, "etat", { sub: "sub-inconnu" });
    expect(reponse.status).toBe(404);
    expect(await reponse.json()).toEqual({ error: "no_scolaire_account" });
    expect(await prisma.utilisateur.count()).toBe(0);
  });

  it("refuse un compte désactivé", async () => {
    const a = await creerUtilisateur({ actif: false });
    const reponse = await appeler(getEtat, "etat", { sub: a.zitadelSub });
    expect(reponse.status).toBe(403);
    expect(await reponse.json()).toEqual({ error: "account_disabled" });
  });

  it("ne met jamais les réponses en cache", async () => {
    const a = await creerUtilisateur();
    const reponse = await appeler(getEtat, "etat", { sub: a.zitadelSub });
    expect(reponse.headers.get("cache-control")).toBe("no-store");
  });
});

describe("GET etat", () => {
  it("indique la connexion MBN et la dernière synchronisation", async () => {
    const a = await creerUtilisateur();
    expect(await lire(getEtat, "etat", a.zitadelSub)).toEqual({
      jour: "2026-11-30",
      fuseauHoraire: "Europe/Paris",
      mbnConnecte: false,
      derniereSynchronisation: null,
    });

    await prisma.utilisateur.update({ where: { id: a.id }, data: { scolengoTokenChiffre: "chiffre" } });
    await prisma.synchronisation.create({
      data: {
        utilisateurId: a.id,
        demarreeLe: new Date("2026-11-30T09:00:00.000Z"),
        termineeLe: new Date("2026-11-30T09:01:00.000Z"),
        statut: "SUCCES",
      },
    });
    expect(await lire(getEtat, "etat", a.zitadelSub)).toMatchObject({
      mbnConnecte: true,
      derniereSynchronisation: {
        demarreeLe: "2026-11-30T09:00:00.000Z",
        termineeLe: "2026-11-30T09:01:00.000Z",
        statut: "SUCCES",
      },
    });
  });
});

describe("GET devoirs", () => {
  async function devoir(utilisateurId: string, matiereId: string, titre: string, date: string, fait = false) {
    return prisma.devoir.create({
      data: { utilisateurId, matiereId, titre, date: new Date(date), statut: fait ? "TERMINE" : "A_FAIRE" },
    });
  }

  it("renvoie les 7 prochains jours et les devoirs en retard, dans le fuseau de l'utilisateur", async () => {
    const a = await creerUtilisateur();
    const maths = await creerMatiere(a.id);
    await devoir(a.id, maths.id, "En retard", "2026-11-27T12:00:00.000Z");
    await devoir(a.id, maths.id, "Passé et fait", "2026-11-27T12:00:00.000Z", true);
    await devoir(a.id, maths.id, "Minuit et demi à Paris", "2026-11-29T23:30:00.000Z");
    await devoir(a.id, maths.id, "Fait aujourd'hui", "2026-11-30T07:00:00.000Z", true);
    await devoir(a.id, maths.id, "Dernier jour", "2026-12-06T22:59:00.000Z");
    await devoir(a.id, maths.id, "Trop tard", "2026-12-06T23:00:00.000Z");

    const { jour, devoirs } = await lire(getDevoirs, "devoirs", a.zitadelSub);
    expect(jour).toBe("2026-11-30");
    expect(devoirs.map((d: { titre: string }) => d.titre)).toEqual([
      "En retard",
      "Minuit et demi à Paris",
      "Fait aujourd'hui",
      "Dernier jour",
    ]);
    expect(devoirs[0]).toMatchObject({ enRetard: true, fait: false, jour: "2026-11-27", matiere: "Mathématiques" });
    expect(devoirs[1]).toMatchObject({ enRetard: false, jour: "2026-11-30" });
    expect(devoirs[2]).toMatchObject({ fait: true });
  });

  it("accepte une autre durée et refuse une durée invalide", async () => {
    const a = await creerUtilisateur();
    const maths = await creerMatiere(a.id);
    await devoir(a.id, maths.id, "Dans dix jours", "2026-12-10T10:00:00.000Z");
    expect((await lire(getDevoirs, "devoirs", a.zitadelSub)).devoirs).toHaveLength(0);
    expect((await lire(getDevoirs, "devoirs?jours=14", a.zitadelSub)).devoirs).toHaveLength(1);
    for (const jours of ["0", "61", "abc", "1.5"]) {
      expect((await appeler(getDevoirs, `devoirs?jours=${jours}`, { sub: a.zitadelSub })).status).toBe(400);
    }
  });

  it("donne la description en texte brut", async () => {
    const a = await creerUtilisateur();
    const maths = await creerMatiere(a.id);
    await prisma.devoir.create({
      data: {
        utilisateurId: a.id,
        matiereId: maths.id,
        titre: "Exercices",
        description: "<p>Ex. <b>3</b> &amp; 4</p>",
        date: new Date("2026-12-01T08:00:00.000Z"),
      },
    });
    const { devoirs } = await lire(getDevoirs, "devoirs", a.zitadelSub);
    expect(devoirs[0].description).toBe("Ex. 3 & 4");
  });

  it("l'utilisateur B ne voit pas les devoirs de A", async () => {
    const a = await creerUtilisateur();
    const b = await creerUtilisateur();
    await devoir(a.id, (await creerMatiere(a.id)).id, "Devoir de A", "2026-12-01T08:00:00.000Z");
    await devoir(b.id, (await creerMatiere(b.id)).id, "Devoir de B", "2026-12-01T08:00:00.000Z");
    const { devoirs } = await lire(getDevoirs, "devoirs", b.zitadelSub);
    expect(devoirs.map((d: { titre: string }) => d.titre)).toEqual(["Devoir de B"]);
  });
});

describe("GET controles", () => {
  it("renvoie les 14 prochains jours sans les faux positifs", async () => {
    const a = await creerUtilisateur();
    const maths = await creerMatiere(a.id);
    const chapitre = await prisma.chapitre.create({ data: { utilisateurId: a.id, matiereId: maths.id, nom: "Fonctions" } });
    const controle = await prisma.controle.create({
      data: {
        utilisateurId: a.id,
        matiereId: maths.id,
        date: new Date("2026-12-03T08:00:00.000Z"),
        chapitreLibre: "Dérivées",
        type: "AUTOMATIQUE",
      },
    });
    await prisma.controleChapitre.create({ data: { controleId: controle.id, chapitreId: chapitre.id } });
    await prisma.controle.create({
      data: { utilisateurId: a.id, matiereId: maths.id, date: new Date("2026-12-04T08:00:00.000Z"), fauxPositif: true },
    });
    await prisma.controle.create({
      data: { utilisateurId: a.id, matiereId: maths.id, date: new Date("2026-12-14T08:00:00.000Z") },
    });
    await prisma.controle.create({
      data: { utilisateurId: a.id, matiereId: maths.id, date: new Date("2026-11-27T08:00:00.000Z") },
    });

    const { controles } = await lire(getControles, "controles", a.zitadelSub);
    expect(controles).toHaveLength(1);
    expect(controles[0]).toMatchObject({
      id: controle.id,
      matiere: "Mathématiques",
      jour: "2026-12-03",
      chapitre: "Dérivées",
      chapitres: ["Fonctions"],
      automatique: true,
    });
    expect((await lire(getControles, "controles?jours=30", a.zitadelSub)).controles).toHaveLength(2);
  });

  it("l'utilisateur B ne voit pas les contrôles de A", async () => {
    const a = await creerUtilisateur();
    const b = await creerUtilisateur();
    await prisma.controle.create({
      data: { utilisateurId: a.id, matiereId: (await creerMatiere(a.id)).id, date: new Date("2026-12-02T08:00:00.000Z") },
    });
    expect((await lire(getControles, "controles", b.zitadelSub)).controles).toEqual([]);
  });
});

describe("GET seances", () => {
  async function seance(utilisateurId: string, externalId: string, debut: string, options: { enseignant?: string; annule?: boolean } = {}) {
    const d = new Date(debut);
    return prisma.seanceEmploiDuTemps.create({
      data: {
        utilisateurId,
        externalId,
        debut: d,
        fin: new Date(d.getTime() + 55 * 60_000),
        matiere: "PHYSIQUE-CHIMIE",
        salle: "B12",
        enseignant: options.enseignant ?? "M. Dupont",
        annule: options.annule ?? false,
      },
    });
  }

  it("renvoie les séances du jour local, annulées signalées", async () => {
    const a = await creerUtilisateur();
    await seance(a.id, "1", "2026-11-29T23:30:00.000Z");
    await seance(a.id, "2", "2026-11-30T07:00:00.000Z", { annule: true });
    await seance(a.id, "3", "2026-11-30T23:00:00.000Z");

    const { jour, seances } = await lire(getSeances, "seances", a.zitadelSub);
    expect(jour).toBe("2026-11-30");
    expect(seances).toHaveLength(2);
    expect(seances[1]).toMatchObject({
      heureDebut: "08:00",
      heureFin: "08:55",
      matiere: "PHYSIQUE-CHIMIE",
      salle: "B12",
      enseignant: "M. Dupont",
      annule: true,
    });

    const demain = await lire(getSeances, "seances?jour=2026-12-01", a.zitadelSub);
    expect(demain.seances).toHaveLength(1);
    expect(demain.seances[0].heureDebut).toBe("00:00");
    expect((await appeler(getSeances, "seances?jour=2026-02-30", { sub: a.zitadelSub })).status).toBe(400);
  });

  it("masque l'enseignant en mode streamer", async () => {
    const a = await creerUtilisateur({ modeStreamer: true });
    await seance(a.id, "1", "2026-11-30T07:00:00.000Z");
    const { seances } = await lire(getSeances, "seances", a.zitadelSub);
    expect(seances[0].enseignant).toBeNull();
  });

  it("l'utilisateur B ne voit pas les séances de A", async () => {
    const a = await creerUtilisateur();
    const b = await creerUtilisateur();
    await seance(a.id, "1", "2026-11-30T07:00:00.000Z");
    expect((await lire(getSeances, "seances", b.zitadelSub)).seances).toEqual([]);
  });
});

describe("GET rappels", () => {
  it("renvoie les rappels actifs du jour de la semaine", async () => {
    const a = await creerUtilisateur();
    const maths = await creerMatiere(a.id);
    await prisma.rappel.create({
      data: { utilisateurId: a.id, matiereId: maths.id, titre: "Calculatrice", jours: [1, 3], heure: "07:00" },
    });
    await prisma.rappel.create({ data: { utilisateurId: a.id, titre: "Sport", jours: [2], heure: "06:45" } });
    await prisma.rappel.create({ data: { utilisateurId: a.id, titre: "Éteint", jours: [1], actif: false } });

    const lundi = await lire(getRappels, "rappels", a.zitadelSub);
    expect(lundi.rappels).toEqual([
      expect.objectContaining({ titre: "Calculatrice", heure: "07:00", matiere: "Mathématiques" }),
    ]);
    const mardi = await lire(getRappels, "rappels?jour=2026-12-01", a.zitadelSub);
    expect(mardi.rappels.map((r: { titre: string }) => r.titre)).toEqual(["Sport"]);
  });

  it("l'utilisateur B ne voit pas les rappels de A", async () => {
    const a = await creerUtilisateur();
    const b = await creerUtilisateur();
    await prisma.rappel.create({ data: { utilisateurId: a.id, titre: "Rappel de A", jours: [1, 2, 3, 4, 5, 6, 7] } });
    expect((await lire(getRappels, "rappels", b.zitadelSub)).rappels).toEqual([]);
  });
});
