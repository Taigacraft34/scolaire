import { prisma } from "@/lib/prisma";
import { ajouterJours, cleJourValide, debutJourFuseau, jourSemaineCle, partiesFuseau } from "@/lib/fuseau";
import { texteDepuisHtml } from "@/lib/texte";
import type { UtilisateurHub } from "@/lib/hub/authentification";

// Lectures exposées à Hub (API /api/v1/hub/*). Toutes filtrent sur
// l'utilisateur résolu par l'authentification ; les jours sont ceux du fuseau
// de l'utilisateur dans scolaire, jamais celui du serveur.

export const JOURS_DEVOIRS_PAR_DEFAUT = 7;
export const JOURS_CONTROLES_PAR_DEFAUT = 14;
export const JOURS_MAX = 60;
const LIMITE = 300;

// Nombre de jours demandé (paramètre de requête) : défaut si absent, null si invalide.
export function lireJours(brut: string | null, defaut: number): number | null {
  if (brut === null || brut === "") return defaut;
  if (!/^\d+$/.test(brut)) return null;
  const n = Number(brut);
  return n >= 1 && n <= JOURS_MAX ? n : null;
}

// Jour demandé ("AAAA-MM-JJ") : aujourd'hui dans le fuseau si absent, null si invalide.
export function lireJour(brut: string | null, utilisateur: UtilisateurHub, maintenant: Date): string | null {
  if (brut === null || brut === "") return partiesFuseau(maintenant, utilisateur.fuseauHoraire).cleJour;
  return cleJourValide(brut) ? brut : null;
}

function aujourdhui(utilisateur: UtilisateurHub, maintenant: Date): string {
  return partiesFuseau(maintenant, utilisateur.fuseauHoraire).cleJour;
}

export async function etatPourHub(utilisateur: UtilisateurHub, maintenant = new Date()) {
  const derniere = await prisma.synchronisation.findFirst({
    where: { utilisateurId: utilisateur.id },
    orderBy: { demarreeLe: "desc" },
    select: { demarreeLe: true, termineeLe: true, statut: true },
  });
  return {
    jour: aujourdhui(utilisateur, maintenant),
    fuseauHoraire: utilisateur.fuseauHoraire,
    mbnConnecte: utilisateur.mbnConnecte,
    derniereSynchronisation: derniere
      ? {
          demarreeLe: derniere.demarreeLe.toISOString(),
          termineeLe: derniere.termineeLe?.toISOString() ?? null,
          statut: derniere.statut,
        }
      : null,
  };
}

// Devoirs des `jours` prochains jours (aujourd'hui compris, faits ou non) et
// devoirs encore à faire dont la date est passée (en retard).
export async function devoirsPourHub(utilisateur: UtilisateurHub, jours: number, maintenant = new Date()) {
  const tz = utilisateur.fuseauHoraire;
  const jour = aujourdhui(utilisateur, maintenant);
  const debut = debutJourFuseau(jour, tz);
  const fin = debutJourFuseau(ajouterJours(jour, jours), tz);

  const devoirs = await prisma.devoir.findMany({
    where: {
      utilisateurId: utilisateur.id,
      OR: [{ date: { gte: debut, lt: fin } }, { statut: "A_FAIRE", date: { lt: debut } }],
    },
    include: { matiere: { select: { nom: true, couleur: true } } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    take: LIMITE,
  });

  return {
    jour,
    devoirs: devoirs.map((d) => ({
      id: d.id,
      titre: d.titre,
      description: d.description ? texteDepuisHtml(d.description) || null : null,
      matiere: d.matiere.nom,
      couleur: d.matiere.couleur,
      date: d.date.toISOString(),
      jour: partiesFuseau(d.date, tz).cleJour,
      heure: d.heure,
      fait: d.statut === "TERMINE",
      enRetard: d.date < debut,
      provenance: d.provenance,
    })),
  };
}

// Contrôles des `jours` prochains jours, faux positifs exclus (comme dans scolaire).
export async function controlesPourHub(utilisateur: UtilisateurHub, jours: number, maintenant = new Date()) {
  const tz = utilisateur.fuseauHoraire;
  const jour = aujourdhui(utilisateur, maintenant);
  const debut = debutJourFuseau(jour, tz);
  const fin = debutJourFuseau(ajouterJours(jour, jours), tz);

  const controles = await prisma.controle.findMany({
    where: { utilisateurId: utilisateur.id, fauxPositif: false, date: { gte: debut, lt: fin } },
    include: {
      matiere: { select: { nom: true, couleur: true } },
      chapitres: { include: { chapitre: { select: { nom: true } } } },
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    take: LIMITE,
  });

  return {
    jour,
    controles: controles.map((c) => ({
      id: c.id,
      matiere: c.matiere.nom,
      couleur: c.matiere.couleur,
      date: c.date.toISOString(),
      jour: partiesFuseau(c.date, tz).cleJour,
      heure: c.heure,
      chapitre: c.chapitreLibre,
      chapitres: c.chapitres.map((l) => l.chapitre.nom),
      commentaire: c.commentaire,
      automatique: c.type === "AUTOMATIQUE",
    })),
  };
}

// Séances de l'emploi du temps d'un jour (annulées comprises, signalées).
export async function seancesPourHub(utilisateur: UtilisateurHub, jour: string) {
  const tz = utilisateur.fuseauHoraire;
  const seances = await prisma.seanceEmploiDuTemps.findMany({
    where: {
      utilisateurId: utilisateur.id,
      debut: { gte: debutJourFuseau(jour, tz), lt: debutJourFuseau(ajouterJours(jour, 1), tz) },
    },
    orderBy: [{ debut: "asc" }, { id: "asc" }],
    take: LIMITE,
  });

  return {
    jour,
    seances: seances.map((s) => ({
      id: s.id,
      debut: s.debut.toISOString(),
      fin: s.fin.toISOString(),
      heureDebut: partiesFuseau(s.debut, tz).label,
      heureFin: partiesFuseau(s.fin, tz).label,
      matiere: s.matiere,
      titre: s.titre,
      salle: s.salle,
      // Le mode streamer masque les noms des enseignants : Hub le respecte aussi.
      enseignant: utilisateur.modeStreamer ? null : s.enseignant,
      couleur: s.couleur,
      annule: s.annule,
    })),
  };
}

// Rappels personnalisés actifs prévus ce jour-là (jour de la semaine).
export async function rappelsPourHub(utilisateur: UtilisateurHub, jour: string) {
  const rappels = await prisma.rappel.findMany({
    where: { utilisateurId: utilisateur.id, actif: true, jours: { has: jourSemaineCle(jour) } },
    include: { matiere: { select: { nom: true } } },
    orderBy: [{ heure: "asc" }, { id: "asc" }],
    take: LIMITE,
  });

  return {
    jour,
    rappels: rappels.map((r) => ({
      id: r.id,
      titre: r.titre,
      description: r.description,
      heure: r.heure,
      matiere: r.matiere?.nom ?? null,
    })),
  };
}
