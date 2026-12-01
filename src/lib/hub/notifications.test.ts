import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confierAHub } from "./notifications";

const JETON = "jeton-de-service-des-tests-unitaires";
const contenu = { titre: "Rappel : Prendre la calculatrice", message: "Mathématiques" };
const CLE = "scolaire:rappel:r1:2026-12-01";

function hubRepond(status: number, corps: unknown) {
  return vi.fn<typeof fetch>(async () => Response.json(corps, { status }));
}

beforeEach(() => {
  process.env.HUB_URL = "http://127.0.0.1:3100";
  process.env.HUB_SERVICE_TOKEN = JETON;
});

afterEach(() => {
  delete process.env.HUB_URL;
  delete process.env.HUB_SERVICE_TOKEN;
});

describe("confierAHub", () => {
  it("envoie le rappel à Hub (jeton, sub, clé) et accepte s'il a un canal", async () => {
    const fetch = hubRepond(201, { created: true, channels: 2 });
    expect(await confierAHub("sub-eleve", contenu, CLE, { fetch })).toBe(true);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("http://127.0.0.1:3100/api/internal/notify");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ authorization: `Bearer ${JETON}` });
    expect(JSON.parse(String(init?.body))).toEqual({
      sub: "sub-eleve",
      title: contenu.titre,
      body: contenu.message,
      idempotencyKey: CLE,
    });
  });

  it("nouvel essai déjà reçu par Hub : accepté s'il a un canal", async () => {
    expect(await confierAHub("sub", contenu, CLE, { fetch: hubRepond(200, { created: false, channels: 1 }) })).toBe(
      true,
    );
  });

  it("repli : aucun canal dans Hub, refus, panne, réponse illisible", async () => {
    for (const reponse of [
      hubRepond(201, { created: true, channels: 0 }),
      hubRepond(409, { error: { code: "module_disabled" } }),
      hubRepond(404, { error: { code: "unknown_user" } }),
      hubRepond(500, {}),
      hubRepond(200, { channels: "beaucoup" }),
      vi.fn<typeof fetch>(async () => new Response("pas du JSON", { status: 200 })),
      vi.fn<typeof fetch>(async () => {
        throw new TypeError("fetch failed");
      }),
    ]) {
      expect(await confierAHub("sub", contenu, CLE, { fetch: reponse })).toBe(false);
    }
  });

  it("sans HUB_URL ou sans jeton : rien n'est appelé", async () => {
    const fetch = hubRepond(201, { channels: 1 });
    delete process.env.HUB_URL;
    expect(await confierAHub("sub", contenu, CLE, { fetch })).toBe(false);
    process.env.HUB_URL = "http://127.0.0.1:3100";
    delete process.env.HUB_SERVICE_TOKEN;
    expect(await confierAHub("sub", contenu, CLE, { fetch })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("titre et message bornés aux limites de Hub", async () => {
    const fetch = hubRepond(201, { channels: 1 });
    await confierAHub("sub", { titre: "t".repeat(300), message: "m".repeat(3000) }, CLE, { fetch });
    const corps = JSON.parse(String(fetch.mock.calls[0]![1]?.body)) as { title: string; body: string };
    expect(corps.title).toHaveLength(200);
    expect(corps.body).toHaveLength(2000);
  });
});
