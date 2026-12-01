import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { creerMatiere, creerUtilisateur, viderBase } from "../../../tests/donnees";
import { traiterNotificationsDues } from "./dispatch";
import { envoyerEmail } from "./email";

// Notifications unifiées (ADR-0003 de Hub, §6) : Hub d'abord, envoi de scolaire en repli.
vi.mock("./email", () => ({ envoyerEmail: vi.fn(async () => undefined) }));

const JETON = "jeton-de-service-des-tests-d-integration";
const hub = vi.fn<typeof fetch>();

beforeEach(async () => {
  process.env.HUB_URL = "http://127.0.0.1:3100";
  process.env.HUB_SERVICE_TOKEN = JETON;
  vi.stubGlobal("fetch", hub);
  hub.mockReset();
  vi.mocked(envoyerEmail).mockClear();
  await viderBase();
});

afterEach(() => {
  delete process.env.HUB_URL;
  delete process.env.HUB_SERVICE_TOKEN;
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** Rappel de contrôle dû maintenant, sur le canal email seulement. */
async function rappelDu() {
  const u = await creerUtilisateur();
  const matiere = await creerMatiere(u.id, "Physique-chimie");
  const controle = await prisma.controle.create({
    data: { utilisateurId: u.id, matiereId: matiere.id, date: new Date(Date.now() + 86_400_000) },
  });
  const notif = await prisma.notification.create({
    data: {
      utilisateurId: u.id,
      controleId: controle.id,
      type: "VEILLE",
      dateEnvoiPrevue: new Date(Date.now() - 60_000),
      canaux: ["EMAIL"],
    },
  });
  return { u, notif };
}

const corpsEnvoye = (appel = 0) =>
  JSON.parse(String(hub.mock.calls[appel]![1]?.body)) as { sub: string; idempotencyKey: string; title: string };

describe("envoi des notifications dues", () => {
  it("Hub s'en charge : pas d'email de scolaire, notification marquée envoyée", async () => {
    const { u, notif } = await rappelDu();
    hub.mockResolvedValue(Response.json({ created: true, channels: 1 }, { status: 201 }));

    await traiterNotificationsDues();

    expect(corpsEnvoye()).toMatchObject({
      sub: u.zitadelSub,
      idempotencyKey: `scolaire:notification:${notif.id}`,
      title: "Contrôle : Physique-chimie",
    });
    expect(envoyerEmail).not.toHaveBeenCalled();
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: notif.id } })).envoyee).toBe(true);
  });

  it("repli : Hub sans canal, refus ou éteint ⇒ email de scolaire, comme avant", async () => {
    for (const reponse of [
      () => Promise.resolve(Response.json({ created: true, channels: 0 }, { status: 201 })),
      () => Promise.resolve(Response.json({ error: { code: "module_disabled" } }, { status: 409 })),
      () => Promise.reject(new TypeError("fetch failed")),
    ]) {
      await viderBase();
      vi.mocked(envoyerEmail).mockClear();
      const { u, notif } = await rappelDu();
      hub.mockImplementation(reponse);

      await traiterNotificationsDues();

      expect(envoyerEmail).toHaveBeenCalledWith(u.email, "Contrôle : Physique-chimie", expect.any(String));
      expect((await prisma.notification.findUniqueOrThrow({ where: { id: notif.id } })).envoyee).toBe(true);
    }
  });

  it("sans HUB_URL : Hub n'est jamais appelé", async () => {
    delete process.env.HUB_URL;
    await rappelDu();
    await traiterNotificationsDues();
    expect(hub).not.toHaveBeenCalled();
    expect(envoyerEmail).toHaveBeenCalledTimes(1);
  });

  it("aucun canal demandé : rien n'est envoyé, ni à Hub ni par email", async () => {
    const { notif } = await rappelDu();
    await prisma.notification.update({ where: { id: notif.id }, data: { canaux: [] } });
    await traiterNotificationsDues();
    expect(hub).not.toHaveBeenCalled();
    expect(envoyerEmail).not.toHaveBeenCalled();
  });

  it("rappel personnalisé : clé du jour, confié à Hub", async () => {
    const u = await creerUtilisateur();
    await prisma.utilisateur.update({ where: { id: u.id }, data: { canauxDevoirParDefaut: ["EMAIL"] } });
    const rappel = await prisma.rappel.create({
      data: { utilisateurId: u.id, titre: "Prendre la calculatrice", jours: [1, 2, 3, 4, 5, 6, 7], heure: "00:00" },
    });
    hub.mockResolvedValue(Response.json({ created: true, channels: 1 }, { status: 201 }));

    await traiterNotificationsDues();

    const jour = (await prisma.rappel.findUniqueOrThrow({ where: { id: rappel.id } })).dernierEnvoiJour;
    expect(jour).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(corpsEnvoye()).toMatchObject({
      sub: u.zitadelSub,
      idempotencyKey: `scolaire:rappel:${rappel.id}:${jour}`,
      title: "Rappel : Prendre la calculatrice",
    });
    expect(envoyerEmail).not.toHaveBeenCalled();
  });
});
