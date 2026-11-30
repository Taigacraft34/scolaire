import type { NextRequest } from "next/server";
import { authentifierHub, erreurHub, reponseHub } from "@/lib/hub/authentification";
import { lireJour, seancesPourHub } from "@/lib/services/hub";

// API Hub : emploi du temps d'un jour (?jour=AAAA-MM-JJ, aujourd'hui par défaut).
export async function GET(request: NextRequest) {
  const utilisateur = await authentifierHub(request);
  if (utilisateur instanceof Response) return utilisateur;
  const jour = lireJour(request.nextUrl.searchParams.get("jour"), utilisateur, new Date());
  if (jour === null) return erreurHub(400, "invalid_request");
  return reponseHub(await seancesPourHub(utilisateur, jour));
}
