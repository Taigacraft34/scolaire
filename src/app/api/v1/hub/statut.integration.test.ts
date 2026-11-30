import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getClientScolengo } from "@/lib/scolengo/client";
import { creerMatiere, creerUtilisateur, viderBase } from "../../../../../tests/donnees";
import { POST } from "./devoirs/[id]/statut/route";

// Client Scolengo simulé (le verrou reste le vrai) : aucun appel réseau.
vi.mock("@/lib/scolengo/client", async (original) => ({
  ...(await original<typeof import("@/lib/scolengo/client")>()),
  getClientScolengo: vi.fn(),
}));

const JETON = "jeton-de-service-des-tests-d-integration";
const MAINTENANT = new Date("2026-11-30T10:00:00.000Z");

function cocher(sub: string, devoirId: string, corps: unknown) {
  const request = new NextRequest(`http://127.0.0.1:4500/api/v1/hub/devoirs/${devoirId}/statut`, {
    method: "POST",
    headers: { authorization: `Bearer ${JETON}`, "x-zitadel-sub": sub, "content-type": "application/json" },
    body: typeof corps === "string" ? corps : JSON.stringify(corps),
  });
  return POST(request, { params: Promise.resolve({ id: devoirId }) });
}

async function devoir(utilisateurId: string, options: { mbn?: boolean; fait?: boolean } = {}) {
  const matiere = await creerMatiere(utilisateurId);
  return prisma.devoir.create({
    data: {
      utilisateurId,
      matiereId: matiere.id,
      titre: "Exercices",
      date: new Date("2026-12-05T08:00:00.000Z"),
      statut: options.fait ? "TERMINE" : "A_FAIRE",
      provenance: options.mbn ? "MBN" : "MANUEL",
      externalId: options.mbn ? "mbn-42" : null,
    },
  });
}

async function statut(devoirId: string) {
  return (await prisma.devoir.findUniqueOrThrow({ where: { id: devoirId } })).statut;
}

beforeAll(() => {
  vi.useFakeTimers({ now: MAINTENANT, toFake: ["Date"] });
});

afterAll(async () => {
  vi.useRealTimers();
  await prisma.$disconnect();
});

beforeEach(async () => {
  process.env.HUB_SERVICE_TOKEN = JETON;
  vi.mocked(getClientScolengo).mockReset();
  await viderBase();
});

afterEach(() => {
  delete process.env.HUB_SERVICE_TOKEN;
});

describe("POST devoirs/{id}/statut", () => {
  it("coche puis décoche un devoir manuel, avec ses rappels", async () => {
    const a = await creerUtilisateur();
    const d = await devoir(a.id);
    await prisma.notification.create({
      data: { utilisateurId: a.id, devoirId: d.id, type: "VEILLE", dateEnvoiPrevue: new Date("2026-12-04T17:00:00.000Z") },
    });

    const coche = await cocher(a.zitadelSub, d.id, { fait: true });
    expect(coche.status).toBe(200);
    expect(await coche.json()).toEqual({ id: d.id, fait: true, mbn: "sans_objet" });
    expect(await statut(d.id)).toBe("TERMINE");
    expect(await prisma.notification.count({ where: { devoirId: d.id, envoyee: false } })).toBe(0);

    const decoche = await cocher(a.zitadelSub, d.id, { fait: false });
    expect(await decoche.json()).toEqual({ id: d.id, fait: false, mbn: "sans_objet" });
    expect(await statut(d.id)).toBe("A_FAIRE");
    expect(await prisma.notification.count({ where: { devoirId: d.id, envoyee: false } })).toBeGreaterThan(0);
    expect(getClientScolengo).not.toHaveBeenCalled();
  });

  it("est idempotent", async () => {
    const a = await creerUtilisateur();
    const d = await devoir(a.id, { mbn: true, fait: true });
    const reponse = await cocher(a.zitadelSub, d.id, { fait: true });
    expect(await reponse.json()).toEqual({ id: d.id, fait: true, mbn: "sans_objet" });
    expect(getClientScolengo).not.toHaveBeenCalled();
  });

  it("reporte le statut d'un devoir MBN sur MonBureauNumérique", async () => {
    const a = await creerUtilisateur();
    const d = await devoir(a.id, { mbn: true });
    const patchHomeworkAssignment = vi.fn().mockResolvedValue({});
    vi.mocked(getClientScolengo).mockResolvedValue({
      getTokenClaims: () => ({ sub: "eleve-mbn" }),
      patchHomeworkAssignment,
    } as unknown as Awaited<ReturnType<typeof getClientScolengo>>);

    const reponse = await cocher(a.zitadelSub, d.id, { fait: true });
    expect(await reponse.json()).toEqual({ id: d.id, fait: true, mbn: "ok" });
    expect(patchHomeworkAssignment).toHaveBeenCalledWith("eleve-mbn", "mbn-42", { done: true }, undefined, []);
    expect(getClientScolengo).toHaveBeenCalledWith(a.id);
    expect(await statut(d.id)).toBe("TERMINE");
  });

  it("change le statut local et journalise si MBN échoue", async () => {
    const a = await creerUtilisateur();
    const d = await devoir(a.id, { mbn: true });
    vi.mocked(getClientScolengo).mockResolvedValue({
      getTokenClaims: () => ({ sub: "eleve-mbn" }),
      patchHomeworkAssignment: vi.fn().mockRejectedValue(new Error("MBN indisponible")),
    } as unknown as Awaited<ReturnType<typeof getClientScolengo>>);

    const reponse = await cocher(a.zitadelSub, d.id, { fait: true });
    expect(await reponse.json()).toEqual({ id: d.id, fait: true, mbn: "echec" });
    expect(await statut(d.id)).toBe("TERMINE");
    const journal = await prisma.journal.findFirstOrThrow({ where: { utilisateurId: a.id, entiteId: d.id } });
    expect(journal.action).toBe("ERREUR");
  });

  it("ne reporte rien sans compte MBN connecté", async () => {
    const a = await creerUtilisateur();
    const d = await devoir(a.id, { mbn: true });
    vi.mocked(getClientScolengo).mockResolvedValue(null);
    const reponse = await cocher(a.zitadelSub, d.id, { fait: true });
    expect(await reponse.json()).toEqual({ id: d.id, fait: true, mbn: "sans_objet" });
    expect(await statut(d.id)).toBe("TERMINE");
  });

  it("refuse un corps invalide", async () => {
    const a = await creerUtilisateur();
    const d = await devoir(a.id);
    for (const corps of [{}, { fait: "true" }, { fait: 1 }, "pas du json", "null", `{"fait":true,"x":"${"a".repeat(1000)}"}`]) {
      const reponse = await cocher(a.zitadelSub, d.id, corps);
      expect(reponse.status).toBe(400);
      expect(await reponse.json()).toEqual({ error: "invalid_request" });
    }
    expect(await statut(d.id)).toBe("A_FAIRE");
  });

  it("répond devoir_not_found pour un devoir inconnu", async () => {
    const a = await creerUtilisateur();
    const reponse = await cocher(a.zitadelSub, "inconnu", { fait: true });
    expect(reponse.status).toBe(404);
    expect(await reponse.json()).toEqual({ error: "devoir_not_found" });
  });

  it("l'utilisateur B ne peut pas cocher le devoir de A", async () => {
    const a = await creerUtilisateur();
    const b = await creerUtilisateur();
    const d = await devoir(a.id);
    const reponse = await cocher(b.zitadelSub, d.id, { fait: true });
    expect(reponse.status).toBe(404);
    expect(await reponse.json()).toEqual({ error: "devoir_not_found" });
    expect(await statut(d.id)).toBe("A_FAIRE");
  });

  it("exige le jeton de service", async () => {
    const a = await creerUtilisateur();
    const d = await devoir(a.id);
    const request = new NextRequest(`http://127.0.0.1:4500/api/v1/hub/devoirs/${d.id}/statut`, {
      method: "POST",
      headers: { "x-zitadel-sub": a.zitadelSub },
      body: JSON.stringify({ fait: true }),
    });
    expect((await POST(request, { params: Promise.resolve({ id: d.id }) })).status).toBe(401);
    expect(await statut(d.id)).toBe("A_FAIRE");
  });
});
