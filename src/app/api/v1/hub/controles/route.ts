import type { NextRequest } from "next/server";
import { authentifierHub, erreurHub, reponseHub } from "@/lib/hub/authentification";
import { controlesPourHub, JOURS_CONTROLES_PAR_DEFAUT, lireJours } from "@/lib/services/hub";

// API Hub : contrôles des prochains jours (?jours=, 14 par défaut), faux positifs exclus.
export async function GET(request: NextRequest) {
  const utilisateur = await authentifierHub(request);
  if (utilisateur instanceof Response) return utilisateur;
  const jours = lireJours(request.nextUrl.searchParams.get("jours"), JOURS_CONTROLES_PAR_DEFAUT);
  if (jours === null) return erreurHub(400, "invalid_request");
  return reponseHub(await controlesPourHub(utilisateur, jours));
}
