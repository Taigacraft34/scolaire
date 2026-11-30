// Heure "murale" d'une date dans le fuseau de l'utilisateur. Les dates Scolengo
// sont stockées en UTC ; pour aligner une grille horaire ou lister les cours du
// jour, on veut l'heure locale affichée, pas l'heure serveur.
export function partiesFuseau(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const val = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const h = Number(val("hour"));
  const m = Number(val("minute"));
  return {
    minutes: h * 60 + m,
    label: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
    cleJour: `${val("year")}-${val("month")}-${val("day")}`,
  };
}

// Jour de la semaine d'une date dans le fuseau de l'utilisateur, numéroté
// comme les rappels : 1 = lundi ... 7 = dimanche.
export function jourSemaineFuseau(date: Date, timeZone: string): number {
  const court = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  const index = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(court);
  return index + 1;
}

// Décalage (ms) entre l'heure murale d'un fuseau et l'UTC à un instant donné.
function decalageFuseau(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const val = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const murale = Date.UTC(val("year"), val("month") - 1, val("day"), val("hour"), val("minute"), val("second"));
  return murale - Math.floor(date.getTime() / 1000) * 1000;
}

const MOTIF_CLE_JOUR = /^\d{4}-\d{2}-\d{2}$/;

// Vrai pour un jour "AAAA-MM-JJ" qui existe au calendrier.
export function cleJourValide(cle: string): boolean {
  if (!MOTIF_CLE_JOUR.test(cle)) return false;
  const [a, m, j] = cle.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
}

// Instant (UTC) du minuit local d'un jour "AAAA-MM-JJ" dans un fuseau, quel que
// soit le fuseau du serveur. Deux passes : le décalage au minuit local peut
// différer de celui au minuit UTC les jours de changement d'heure.
export function debutJourFuseau(cleJour: string, timeZone: string): Date {
  const [a, m, j] = cleJour.split("-").map(Number);
  const minuitUtc = Date.UTC(a, m - 1, j);
  let instant = minuitUtc - decalageFuseau(new Date(minuitUtc), timeZone);
  instant = minuitUtc - decalageFuseau(new Date(instant), timeZone);
  return new Date(instant);
}

// Jour "AAAA-MM-JJ" décalé de n jours (calendrier, sans fuseau).
export function ajouterJours(cleJour: string, n: number): string {
  const [a, m, j] = cleJour.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, j + n)).toISOString().slice(0, 10);
}

// Jour de la semaine d'un jour "AAAA-MM-JJ" : 1 = lundi ... 7 = dimanche.
export function jourSemaineCle(cleJour: string): number {
  const [a, m, j] = cleJour.split("-").map(Number);
  return ((new Date(Date.UTC(a, m - 1, j)).getUTCDay() + 6) % 7) + 1;
}
