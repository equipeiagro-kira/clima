import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const catalog = JSON.parse(
  await readFile(path.join(ROOT, "public", "data", "catalog.json"), "utf8"),
) as { availableYears: number[] };
const files = await readdir(path.join(ROOT, "public", "data", "rainfall"));
const completedYears = files
  .filter((file) => file.endsWith(".json"))
  .map((file) => Number(file.replace(".json", "")))
  .filter(Number.isFinite)
  .sort((a, b) => a - b);
const missingYears = catalog.availableYears.filter((year) => !completedYears.includes(year));

console.log(`Concluídos (${completedYears.length}): ${completedYears.join(", ") || "nenhum"}`);
console.log(`Pendentes (${missingYears.length}): ${missingYears.join(", ") || "nenhum"}`);

if (missingYears.length > 0) {
  console.log(
    `Retomar com: pnpm data:rainfall -- --start ${missingYears[0]} --end ${missingYears.at(-1)}`,
  );
}
