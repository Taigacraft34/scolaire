import { authentifierHub, reponseHub } from "@/lib/hub/authentification";
import { etatPourHub } from "@/lib/services/hub";

// API Hub (ADR-0003 de Hub) : connexion MBN et dernière synchronisation.
export async function GET(request: Request) {
  const utilisateur = await authentifierHub(request);
  if (utilisateur instanceof Response) return utilisateur;
  return reponseHub(await etatPourHub(utilisateur));
}
