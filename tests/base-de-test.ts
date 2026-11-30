import { execFileSync } from "node:child_process";
import { Client } from "pg";

// Prépare la base de test : la crée si besoin, puis applique les migrations.
export default async function preparerBaseDeTest() {
  const url = new URL(process.env.SCOLAIRE_TEST_DATABASE_URL!);
  const nom = url.pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(nom)) {
    throw new Error(`Base de test refusée : « ${nom} » doit se terminer par _test.`);
  }

  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const existe = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [nom]);
    if (existe.rowCount === 0) await client.query(`CREATE DATABASE "${nom}"`);
  } finally {
    await client.end();
  }

  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url.toString() },
    stdio: "inherit",
  });
}
