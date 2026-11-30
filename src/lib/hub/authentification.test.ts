import { describe, expect, it } from "vitest";
import { jetonServiceValide, viaCloudflare } from "./authentification";

describe("jetonServiceValide", () => {
  const jeton = "un-jeton-de-service-assez-long-pour-les-tests";

  it("accepte le bon jeton Bearer", () => {
    expect(jetonServiceValide(jeton, `Bearer ${jeton}`)).toBe(true);
  });

  it("refuse un mauvais jeton, un autre schéma ou une absence", () => {
    expect(jetonServiceValide(jeton, `Bearer ${jeton}x`)).toBe(false);
    expect(jetonServiceValide(jeton, "Bearer court")).toBe(false);
    expect(jetonServiceValide(jeton, jeton)).toBe(false);
    expect(jetonServiceValide(jeton, `Basic ${jeton}`)).toBe(false);
    expect(jetonServiceValide(jeton, null)).toBe(false);
  });

  it("refuse tout si aucun jeton n'est configuré", () => {
    expect(jetonServiceValide(undefined, "Bearer ")).toBe(false);
    expect(jetonServiceValide("", "Bearer ")).toBe(false);
  });
});

describe("viaCloudflare", () => {
  it("détecte une requête passée par le tunnel", () => {
    expect(viaCloudflare(new Request("http://x/", { headers: { "CF-Connecting-IP": "1.2.3.4" } }))).toBe(true);
    expect(viaCloudflare(new Request("http://x/"))).toBe(false);
  });
});
