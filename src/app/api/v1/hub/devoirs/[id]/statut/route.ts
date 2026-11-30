import type { NextRequest } from "next/server";
import { authentifierHub, erreurHub, reponseHub } from "@/lib/hub/authentification";
import { definirStatutDevoir } from "@/lib/services/devoirs";

const TAILLE_MAX_CORPS = 1_000;

// Corps attendu : { "fait": true | false }.
async function lireFait(request: Request): Promise<boolean | null> {
  const brut = await request.text();
  if (brut.length > TAILLE_MAX_CORPS) return null;
  try {
    const corps: unknown = JSON.parse(brut);
    if (typeof corps !== "object" || corps === null) return null;
    const fait = (corps as { fait?: unknown }).fait;
    return typeof fait === "boolean" ? fait : null;
  } catch {
    return null;
  }
}

// API Hub : marque un devoir fait ou à faire (idempotent), avec report sur
// MonBureauNumérique sous le même verrou que la page Devoirs.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/v1/hub/devoirs/[id]/statut">) {
  const utilisateur = await authentifierHub(request);
  if (utilisateur instanceof Response) return utilisateur;

  const fait = await lireFait(request);
  if (fait === null) return erreurHub(400, "invalid_request");

  const { id } = await ctx.params;
  const resultat = await definirStatutDevoir(utilisateur.id, id, fait);
  if (!resultat) return erreurHub(404, "devoir_not_found");
  return reponseHub(resultat);
}
