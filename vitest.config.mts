import path from "node:path";
import { defineConfig } from "vitest/config";

// Tests unitaires toujours ; tests d'intégration (fichiers *.integration.test.ts)
// seulement si SCOLAIRE_TEST_DATABASE_URL désigne une base dédiée aux tests
// (nom terminé par _test), jamais la base de l'application.
const urlTest = process.env.SCOLAIRE_TEST_DATABASE_URL;

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["src/**/*.test.ts"],
    exclude: urlTest ? [] : ["src/**/*.integration.test.ts"],
    env: urlTest ? { DATABASE_URL: urlTest } : {},
    globalSetup: urlTest ? ["./tests/base-de-test.ts"] : [],
    // Une seule base partagée : les fichiers d'intégration ne tournent pas en parallèle.
    fileParallelism: false,
  },
});
