import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, "..");
const repoRoot = frontendRoot;
const allowed = path.normalize(path.join("types", "contracts.ts"));
const matches = [];

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === ".git") {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }
    if (!fullPath.endsWith(".ts") && !fullPath.endsWith(".tsx")) {
      continue;
    }
    const text = fs.readFileSync(fullPath, "utf8");
    if (/\bexport\s+interface\s+Decision\b/.test(text)) {
      matches.push(path.relative(repoRoot, fullPath));
    }
  }
}

walk(repoRoot);

if (matches.length !== 1 || path.normalize(matches[0]) !== allowed) {
  console.error("Contract SSOT check failed.");
  console.error("Expected only one Decision definition at:", allowed);
  console.error("Found:", matches);
  process.exit(1);
}

console.log("Contract SSOT check passed:", matches[0]);
