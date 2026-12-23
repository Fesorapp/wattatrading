import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/**
 * Auditoría de aislamiento del Laboratorio (Fase 2):
 * la UI y la lógica del reproductor no pueden tocar el flujo real de la app
 * (trading, sync, cuentas, ledger, bridge) ni comandos que persistan estado.
 */

const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const LAB_LIB = join(SRC, "lib", "lab");
const LAB_COMPONENTS = join(SRC, "components", "lab");

const FORBIDDEN_MODULES = ["trading", "sync", "accounts", "ledger", "bridge"];
const FORBIDDEN_COMMANDS = ["save_state", "sync_push", "send_webhook"];

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function labLibFiles(): string[] {
  return walk(LAB_LIB).filter((file) => {
    const rel = relative(LAB_LIB, file).replace(/\\/g, "/");
    if (rel === "history.ts") return false;
    if (rel.startsWith("engine/")) return false;
    return true;
  });
}

function labComponentFiles(): string[] {
  return walk(LAB_COMPONENTS);
}

function extractSpecifiers(content: string): string[] {
  const patterns = [
    /\bfrom\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\s+["']([^"']+)["']/g,
  ];
  const found: string[] = [];
  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) {
      found.push(match[1]);
    }
  }
  return found;
}

function forbiddenModuleFor(specifier: string, filePath: string): string | null {
  let target: string | null = null;
  if (specifier.startsWith("@/")) {
    target = join(SRC, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    target = resolve(dirname(filePath), specifier);
  }
  if (!target) return null;
  const rel = relative(SRC, target).replace(/\\/g, "/");
  const parts = rel.split("/");
  if (parts[0] !== "lib") return null;
  const name = (parts[1] ?? "").replace(/\.(ts|tsx|js|jsx|mjs|cjs)$/, "");
  return FORBIDDEN_MODULES.includes(name) ? name : null;
}

function filesToAudit(): string[] {
  return [...labLibFiles(), ...labComponentFiles()];
}

test("hay archivos del Laboratorio que auditar (lógica y componentes)", () => {
  const lib = labLibFiles().map((file) => relative(LAB_LIB, file).replace(/\\/g, "/"));
  const components = labComponentFiles().map((file) =>
    relative(LAB_COMPONENTS, file).replace(/\\/g, "/"),
  );
  assert.ok(lib.includes("replay.ts"), `falta src/lib/lab/replay.ts (${lib.join(", ")})`);
  assert.ok(lib.includes("demoBars.ts"), `falta src/lib/lab/demoBars.ts (${lib.join(", ")})`);
  assert.ok(
    components.includes("LabView.tsx"),
    `falta src/components/lab/LabView.tsx (${components.join(", ")})`,
  );
});

test("ningún archivo del Laboratorio importa trading/sync/accounts/ledger/bridge", () => {
  const files = filesToAudit();
  const problems: string[] = [];
  for (const file of files) {
    const content = readFileSync(file, "utf8");
    for (const specifier of extractSpecifiers(content)) {
      const forbidden = forbiddenModuleFor(specifier, file);
      if (forbidden) {
        problems.push(`${relative(ROOT, file)} importa ${specifier} (módulo ${forbidden})`);
      }
    }
    const direct = new RegExp(
      `@/lib/(${FORBIDDEN_MODULES.join("|")})(?![\\w-])`,
      "g",
    );
    for (const match of content.matchAll(direct)) {
      problems.push(`${relative(ROOT, file)} referencia ${match[0]}`);
    }
  }
  assert.deepEqual(problems, [], problems.join("\n"));
});

test("ningún archivo del Laboratorio invoca save_state, sync_push ni send_webhook", () => {
  const files = filesToAudit();
  const problems: string[] = [];
  const pattern = new RegExp(`\\b(${FORBIDDEN_COMMANDS.join("|")})\\b`, "g");
  for (const file of files) {
    const content = readFileSync(file, "utf8");
    for (const match of content.matchAll(pattern)) {
      problems.push(`${relative(ROOT, file)} contiene «${match[0]}»`);
    }
  }
  assert.deepEqual(problems, [], problems.join("\n"));
});

test("los componentes del Laboratorio no usan alert() ni localStorage con claves ajenas", () => {
  const files = labComponentFiles();
  const problems: string[] = [];
  for (const file of files) {
    const content = readFileSync(file, "utf8");
    if (/\balert\s*\(/.test(content)) {
      problems.push(`${relative(ROOT, file)} usa alert()`);
    }
    for (const match of content.matchAll(
      /localStorage\s*(?:\.\s*(?:getItem|setItem|removeItem)\s*\(\s*|\[\s*)["']([^"']+)["']/g,
    )) {
      if (match[1] !== "wata.lab.ui.v1") {
        problems.push(`${relative(ROOT, file)} usa localStorage["${match[1]}"]`);
      }
    }
  }
  assert.deepEqual(problems, [], problems.join("\n"));
});

test("la lógica pura del Laboratorio no escribe preferencias ni estado de la app", () => {
  const files = labLibFiles();
  const problems: string[] = [];
  for (const file of files) {
    const content = readFileSync(file, "utf8");
    if (/localStorage/.test(content)) {
      const rel = relative(ROOT, file);
      const allowed = /localStorage\s*(?:\.\s*(?:getItem|setItem|removeItem)\s*\(\s*|\[\s*)["']wata\.lab\.ui\.v1["']/.test(
        content,
      );
      if (!allowed) problems.push(`${rel} usa localStorage fuera de wata.lab.ui.v1`);
    }
    if (/userdata\.json/.test(content)) {
      problems.push(`${relative(ROOT, file)} menciona userdata.json`);
    }
  }
  assert.deepEqual(problems, [], problems.join("\n"));
});

test("src/lib/sync.ts no conoce el Laboratorio (ni lab_ ni \"lab\")", () => {
  const syncPath = join(SRC, "lib", "sync.ts");
  assert.ok(existsSync(syncPath), "falta src/lib/sync.ts");
  const content = readFileSync(syncPath, "utf8");
  assert.ok(!/lab_/i.test(content), "src/lib/sync.ts contiene «lab_»");
  assert.ok(!/["']lab["']/i.test(content), 'src/lib/sync.ts contiene "lab"');
});
