import { createHash, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";

// Authentification de l'API machine-à-machine appelée par Hub (/api/v1/hub/*,
// ADR-0003 de Hub). Hub présente un jeton partagé (HUB_SERVICE_TOKEN) et
// désigne l'utilisateur par son identifiant ZITADEL (en-tête X-Zitadel-Sub),
// identique dans les deux applications. Aucune table de liaison, et l'API ne
// crée jamais de compte (la liste blanche resterait sinon contournée).
//
// Fonction optionnelle : sans HUB_SERVICE_TOKEN, toutes les routes répondent
// 404 et l'application fonctionne exactement comme avant.

export type CodeErreurHub =
  | "not_found"
  | "unauthorized"
  | "invalid_request"
  | "no_scolaire_account"
  | "account_disabled"
  | "mbn_not_connected"
  | "devoir_not_found";

export interface UtilisateurHub {
  id: string;
  fuseauHoraire: string;
  mbnConnecte: boolean;
  modeStreamer: boolean;
}

const LONGUEUR_MAX_SUB = 200;

export function reponseHub(donnees: unknown, status = 200): Response {
  return Response.json(donnees, { status, headers: { "Cache-Control": "no-store" } });
}

export function erreurHub(status: number, code: CodeErreurHub): Response {
  return reponseHub({ error: code }, status);
}

function empreinte(valeur: string): Buffer {
  return createHash("sha256").update(valeur).digest();
}

// Comparaison en temps constant (les empreintes ont toujours la même longueur,
// ce qui ne révèle pas non plus la longueur du jeton attendu).
export function jetonServiceValide(attendu: string | undefined, entete: string | null): boolean {
  if (!attendu || !entete?.startsWith("Bearer ")) return false;
  return timingSafeEqual(empreinte(attendu), empreinte(entete.slice("Bearer ".length)));
}

// Une requête arrivée par le tunnel Cloudflare porte toujours cet en-tête
// (ajouté par cloudflared, impossible à retirer côté client). Hub appelle
// scolaire directement sur le réseau local, sans lui : l'API reste donc
// invisible depuis le nom public, en plus de la barrière du jeton.
export function viaCloudflare(request: Request): boolean {
  return request.headers.has("cf-connecting-ip");
}

export async function authentifierHub(request: Request): Promise<UtilisateurHub | Response> {
  const jeton = process.env.HUB_SERVICE_TOKEN;
  if (!jeton || viaCloudflare(request)) return erreurHub(404, "not_found");
  if (!jetonServiceValide(jeton, request.headers.get("authorization"))) {
    return erreurHub(401, "unauthorized");
  }

  const sub = request.headers.get("x-zitadel-sub")?.trim();
  if (!sub || sub.length > LONGUEUR_MAX_SUB) return erreurHub(400, "invalid_request");

  const utilisateur = await prisma.utilisateur.findUnique({
    where: { zitadelSub: sub },
    select: { id: true, actif: true, fuseauHoraire: true, scolengoTokenChiffre: true, modeStreamer: true },
  });
  if (!utilisateur) return erreurHub(404, "no_scolaire_account");
  if (!utilisateur.actif) return erreurHub(403, "account_disabled");

  return {
    id: utilisateur.id,
    fuseauHoraire: utilisateur.fuseauHoraire || "Europe/Paris",
    mbnConnecte: utilisateur.scolengoTokenChiffre !== null,
    modeStreamer: utilisateur.modeStreamer,
  };
}
