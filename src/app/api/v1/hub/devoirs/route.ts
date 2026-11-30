import type { NextRequest } from "next/server";
import { authentifierHub, erreurHub, reponseHub } from "@/lib/hub/authentification";
import { devoirsPourHub, JOURS_DEVOIRS_PAR_DEFAUT, lireJours } from "@/lib/services/hub";

// API Hub : devoirs des prochains jours (?jours=, 7 par défaut) et devoirs en retard.
export async function GET(request: NextRequest) {
  const utilisateur = await authentifierHub(request);
  if (utilisateur instanceof Response) return utilisateur;
  const jours = lireJours(request.nextUrl.searchParams.get("jours"), JOURS_DEVOIRS_PAR_DEFAUT);
  if (jours === null) return erreurHub(400, "invalid_request");
  return reponseHub(await devoirsPourHub(utilisateur, jours));
}
