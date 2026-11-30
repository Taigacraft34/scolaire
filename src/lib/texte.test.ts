import { describe, expect, it } from "vitest";
import { texteDepuisHtml } from "./texte";

describe("texteDepuisHtml", () => {
  it("retire les balises et garde les retours à la ligne", () => {
    expect(texteDepuisHtml("<p>Exercice <b>12</b> page 45</p><p>Relire le cours</p>")).toBe(
      "Exercice 12 page 45\nRelire le cours",
    );
    expect(texteDepuisHtml("Ligne 1<br>Ligne 2<br/>Ligne 3")).toBe("Ligne 1\nLigne 2\nLigne 3");
  });

  it("transforme les listes en puces", () => {
    expect(texteDepuisHtml("<ul><li>Un</li><li>Deux</li></ul>")).toBe("• Un\n• Deux");
  });

  it("décode les entités", () => {
    expect(texteDepuisHtml("Fran&ccedil;ais &amp; anglais &lt;3 &#233;t&#xE9;&nbsp;!")).toBe(
      "Fran&ccedil;ais & anglais <3 été !",
    );
  });

  it("ignore scripts et styles et resserre les lignes vides", () => {
    expect(texteDepuisHtml("<style>p{}</style><script>alert(1)</script><div>A</div><div></div><div></div><div>B</div>")).toBe(
      "A\n\nB",
    );
    expect(texteDepuisHtml("   ")).toBe("");
  });
});
