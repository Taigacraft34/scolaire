import { prisma } from "@/lib/prisma";
import { avecVerrouScolengo, getClientScolengo } from "@/lib/scolengo/client";
import { genererRappelsPourDevoir, supprimerRappelsDevoirNonEnvoyes } from "@/lib/notifications/rappels";

// Statut d'un devoir, partagé par l'action de la page (case à cocher) et par
// l'API Hub : même code, donc même verrou Scolengo (le jeton de
// rafraîchissement est à usage unique, voir avecVerrouScolengo).

export type ResultatMbn = "ok" | "echec" | "sans_objet";

export interface ResultatStatutDevoir {
  id: string;
  fait: boolean;
  // Report sur MonBureauNumérique : "sans_objet" pour un devoir manuel, sans
  // compte MBN connecté ou quand le statut ne change pas.
  mbn: ResultatMbn;
}

// Marque un devoir de l'utilisateur fait ou à faire. Renvoie null si le devoir
// n'existe pas ou appartient à quelqu'un d'autre. Idempotent : redemander le
// statut actuel ne change rien. Un échec du report sur MBN est consigné dans le
// journal sans bloquer le changement local (comportement historique).
export async function definirStatutDevoir(
  utilisateurId: string,
  devoirId: string,
  fait: boolean,
): Promise<ResultatStatutDevoir | null> {
  const devoir = await prisma.devoir.findFirst({ where: { id: devoirId, utilisateurId } });
  if (!devoir) return null;

  const nouveauStatut = fait ? "TERMINE" : "A_FAIRE";
  if (devoir.statut === nouveauStatut) return { id: devoir.id, fait, mbn: "sans_objet" };

  let mbn: ResultatMbn = "sans_objet";
  if (devoir.provenance === "MBN" && devoir.externalId) {
    const externalId = devoir.externalId;
    try {
      // Meme verrou que la synchronisation : evite de rafraichir le token en
      // parallele d'une synchro planifiee (voir avecVerrouScolengo).
      await avecVerrouScolengo(utilisateurId, async () => {
        const client = await getClientScolengo(utilisateurId);
        if (client) {
          // Includes vides : la reponse n'est pas utilisee, et l'include par
          // defaut "teacher.person" fait planter le serveur Scolengo (voir
          // le meme correctif dans sync.ts).
          await client.patchHomeworkAssignment(client.getTokenClaims().sub, externalId, { done: fait }, undefined, []);
          mbn = "ok";
        }
      });
    } catch (e) {
      mbn = "echec";
      await prisma.journal.create({
        data: {
          utilisateurId,
          action: "ERREUR",
          entiteType: "Devoir",
          entiteId: devoir.id,
          metadonnees: { erreur: e instanceof Error ? e.message : String(e), contexte: "patchHomeworkAssignment" },
        },
      });
    }
  }

  await prisma.devoir.update({ where: { id: devoir.id }, data: { statut: nouveauStatut } });

  // Un devoir fait n'a plus besoin de rappels ; s'il repasse "a faire" on les
  // reprogramme (ceux dont l'echeance n'est pas deja passee).
  if (fait) {
    await supprimerRappelsDevoirNonEnvoyes(devoir.id);
  } else {
    await genererRappelsPourDevoir(devoir.id, utilisateurId);
  }

  return { id: devoir.id, fait, mbn };
}
