// Notifications unifiées (ADR-0003 de Hub, §6) : avant d'envoyer un rappel
// elle-même, scolaire le confie à Hub, qui l'envoie sur les canaux réglés dans
// Hub (préférences, heures calmes). Si Hub est éteint, injoignable, ne connaît
// pas l'élève, n'a pas le service Scolaire activé ou n'a aucun canal pour le
// livrer, scolaire envoie comme avant (repli) : aucun rappel n'est perdu.
//
// Fonction optionnelle : sans HUB_URL (ou sans HUB_SERVICE_TOKEN), rien ne
// change. La clé d'idempotence est la même à chaque nouvel essai : Hub ne crée
// jamais deux fois la même notification.

export const DELAI_HUB_MS = 3_000;

export interface ContenuNotification {
  titre: string;
  message: string;
}

// `true` si Hub se charge de la notification (au moins un canal pour la livrer,
// éventuellement après les heures calmes). Ne lève jamais d'exception.
export async function confierAHub(
  zitadelSub: string,
  contenu: ContenuNotification,
  cle: string,
  options: { fetch?: typeof fetch } = {},
): Promise<boolean> {
  const base = process.env.HUB_URL;
  const jeton = process.env.HUB_SERVICE_TOKEN;
  if (!base || !jeton) return false;

  try {
    const reponse = await (options.fetch ?? fetch)(new URL("/api/internal/notify", base), {
      method: "POST",
      headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" },
      body: JSON.stringify({
        sub: zitadelSub,
        title: contenu.titre.slice(0, 200),
        body: contenu.message.slice(0, 2000) || undefined,
        idempotencyKey: cle,
      }),
      signal: AbortSignal.timeout(DELAI_HUB_MS),
      redirect: "error",
      cache: "no-store",
    });
    if (!reponse.ok) return false;
    const corps = (await reponse.json()) as { channels?: unknown };
    return typeof corps.channels === "number" && corps.channels > 0;
  } catch {
    return false;
  }
}
