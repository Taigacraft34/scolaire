import { prisma } from "@/lib/prisma";
import type { UtilisateurHub } from "@/lib/hub/authentification";

// Outils des tests d'intégration : base vidée entre les tests, utilisateurs factices.
export async function viderBase() {
  await prisma.$executeRawUnsafe('TRUNCATE "utilisateurs" CASCADE');
}

let compteur = 0;

export async function creerUtilisateur(options: { fuseauHoraire?: string; actif?: boolean; modeStreamer?: boolean } = {}) {
  compteur += 1;
  return prisma.utilisateur.create({
    data: {
      zitadelSub: `sub-${compteur}-${Date.now()}`,
      email: `eleve${compteur}-${Date.now()}@exemple.test`,
      fuseauHoraire: options.fuseauHoraire ?? "Europe/Paris",
      actif: options.actif ?? true,
      modeStreamer: options.modeStreamer ?? false,
    },
  });
}

export function pourHub(u: { id: string; fuseauHoraire: string; modeStreamer: boolean }): UtilisateurHub {
  return { id: u.id, fuseauHoraire: u.fuseauHoraire, mbnConnecte: false, modeStreamer: u.modeStreamer };
}

export async function creerMatiere(utilisateurId: string, nom = "Mathématiques") {
  return prisma.matiere.create({ data: { utilisateurId, nom, couleur: "#3366ff" } });
}
