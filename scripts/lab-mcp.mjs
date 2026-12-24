#!/usr/bin/env node
/**
 * Servidor MCP headless del Laboratorio de WATATRADING (modo VPS).
 *
 * Usa el mismo núcleo portable que la app (`src/lib/lab/serviceCore.ts`), el
 * mismo motor (`runLab`, wrun-ts compilado a WASM) y los mismos handlers de
 * herramientas (`src/lib/lab/tools.ts`). No necesita ventana, Tauri ni la app
 * abierta: habla JSON-RPC 2.0 por stdio (un mensaje JSON por línea) y guarda
 * cada experimento en `{data-dir}/lab/experiments/<id>.json`, el mismo formato
 * que importa el Laboratorio de escritorio.
 *
 * Uso:
 *   npx tsx scripts/lab-mcp.mjs --mcp --data-dir <carpeta> [--datasets-dir <carpeta>]
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { LAB_ENGINE_VERSION } from "../src/lib/lab/engine/core.ts";
import { runLab } from "../src/lib/lab/engine/run.ts";
import { DEMO_DATASET_ID, makeDemoBars } from "../src/lib/lab/demoBars.ts";
import { createLabService } from "../src/lib/lab/serviceCore.ts";
import { createLabToolHandlers } from "../src/lib/lab/tools.ts";

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const DEFAULT_PROTOCOL_VERSION = "2025-06-18";
const SERVER_VERSION = "1.0.0";
const EXPERIMENT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

const USAGE = `Servidor MCP headless del Laboratorio de WATATRADING (modo VPS).

Uso:
  npx tsx scripts/lab-mcp.mjs --mcp [opciones]

Opciones:
  --mcp                    Arranca el servidor MCP por stdio (JSON-RPC 2.0).
  --data-dir <ruta>        Carpeta del runner; guarda en <ruta>/lab/experiments.
                           Por defecto WATA_LAB_DATA_DIR o ~/.wattatrading-lab.
  --datasets-dir <ruta>    Carpeta con lab/registry.json y lab/history (copia de
                           los datos de la app). Por defecto, la misma data-dir.
  --help                   Muestra esta ayuda.

Herramientas expuestas: wata_lab_templates, wata_lab_run, wata_lab_results,
wata_lab_reveal_oos. El OOS se revela una sola vez por experimento.
`;

function parseArgs(argv) {
  const options = { dataDir: null, datasetsDir: null, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (arg === "--mcp") continue;
    const equals = arg.indexOf("=");
    const key = equals >= 0 ? arg.slice(0, equals) : arg;
    let value;
    if (equals >= 0) {
      value = arg.slice(equals + 1);
    } else {
      if (index + 1 >= argv.length) {
        throw new Error(`Falta el valor de ${key}. Usa --help para ver las opciones.`);
      }
      value = argv[index + 1];
      index += 1;
    }
    if (key === "--data-dir") options.dataDir = value;
    else if (key === "--datasets-dir") options.datasetsDir = value;
    else throw new Error(`Opción desconocida: ${key}. Usa --help para ver las opciones.`);
  }
  return options;
}

function resolveDataDir(explicit) {
  if (explicit) return path.resolve(explicit);
  if (process.env.WATA_LAB_DATA_DIR) return path.resolve(process.env.WATA_LAB_DATA_DIR);
  return path.join(os.homedir(), ".wattatrading-lab");
}

function parseNdjson(bytes, filePath) {
  const text = bytes.toString("utf8").replace(/^\uFEFF/, "");
  const t = [];
  const o = [];
  const h = [];
  const l = [];
  const c = [];
  const v = [];
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch (error) {
      throw new Error(
        `El archivo de historial está dañado (línea ${index + 1}): ${filePath}. Detalle: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    for (const key of ["t", "o", "h", "l", "c", "v"]) {
      if (typeof row[key] !== "number" || !Number.isFinite(row[key])) {
        throw new Error(
          `El archivo de historial está dañado (línea ${index + 1}): campo "${key}" inválido en ${filePath}.`,
        );
      }
    }
    t.push(row.t);
    o.push(row.o);
    h.push(row.h);
    l.push(row.l);
    c.push(row.c);
    v.push(row.v);
  }
  if (t.length === 0) {
    throw new Error(`El archivo de historial está vacío: ${filePath}.`);
  }
  return { t, o, h, l, c, v };
}

function createRunner({ dataDir, datasetsDir }) {
  const experimentsDir = path.join(dataDir, "lab", "experiments");

  function loadRegistryDatasets() {
    const registryPath = path.join(datasetsDir, "lab", "registry.json");
    if (!fs.existsSync(registryPath)) return [];
    try {
      const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
      const list = Array.isArray(registry?.datasets) ? registry.datasets : [];
      return list.filter(
        (item) =>
          item &&
          typeof item.id === "string" &&
          typeof item.sha256 === "string" &&
          item.id !== DEMO_DATASET_ID &&
          item.exchange !== "demo",
      );
    } catch (error) {
      console.error(
        `Registro de datasets ilegible (${registryPath}): ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  async function listDatasets() {
    const demo = makeDemoBars().meta;
    return [demo, ...loadRegistryDatasets().filter((item) => item.id !== demo.id)];
  }

  async function readBars(meta) {
    if (meta.id === DEMO_DATASET_ID || meta.exchange === "demo") {
      return makeDemoBars().bars;
    }
    const ndjsonPath = path.join(
      datasetsDir,
      "lab",
      "history",
      String(meta.exchange),
      String(meta.symbol),
      `${String(meta.interval)}.ndjson`,
    );
    if (!fs.existsSync(ndjsonPath)) {
      throw new Error(
        `No existe el archivo del dataset «${meta.id}» en ${ndjsonPath}. Copia lab/history y lab/registry.json en --datasets-dir.`,
      );
    }
    const bytes = fs.readFileSync(ndjsonPath);
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual.toLowerCase() !== String(meta.sha256).toLowerCase()) {
      throw new Error(
        `El archivo de historial no coincide con su sha256 (se esperaba ${meta.sha256}, se obtuvo ${actual}).`,
      );
    }
    return { meta, ...parseNdjson(bytes, ndjsonPath) };
  }

  function experimentPath(id) {
    if (typeof id !== "string" || !EXPERIMENT_ID_RE.test(id)) {
      throw new Error("Id de experimento no válido.");
    }
    return path.join(experimentsDir, `${id}.json`);
  }

  async function getRecord(id) {
    if (typeof id !== "string" || !EXPERIMENT_ID_RE.test(id)) return null;
    const target = path.join(experimentsDir, `${id}.json`);
    if (!fs.existsSync(target)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(target, "utf8"));
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }

  async function listRecords() {
    if (!fs.existsSync(experimentsDir)) return [];
    const out = [];
    for (const entry of fs.readdirSync(experimentsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const target = path.join(experimentsDir, entry.name);
      try {
        const parsed = JSON.parse(fs.readFileSync(target, "utf8"));
        if (parsed && typeof parsed === "object" && typeof parsed.id === "string") out.push(parsed);
      } catch {
        // Un archivo dañado no bloquea el historial.
      }
    }
    out.sort((a, b) =>
      String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")),
    );
    return out;
  }

  async function saveRecord(record) {
    const target = experimentPath(record.id);
    fs.mkdirSync(experimentsDir, { recursive: true });
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    fs.renameSync(tmp, target);
  }

  const service = createLabService({
    runInput: (input, onProgress) => runLab(input, onProgress),
    getRecord,
    saveRecord,
    listDatasets,
    readBars,
  });

  const tools = createLabToolHandlers({
    service,
    listDatasets,
    listExperiments: listRecords,
    getExperiment: getRecord,
  });

  return { tools, dataDir, datasetsDir, experimentsDir };
}

function toolDefs() {
  return [
    {
      name: "wata_lab_templates",
      title: "Plantillas y datasets del Laboratorio",
      description:
        "Lista las plantillas de estrategia del Laboratorio (id, versión, parámetros con rango y paso, reglas y stop de seguridad), los datasets disponibles (demo e historial copiado en el VPS) y las reglas fijas del harness: reparto IS/OOS 70/30, costes 5+1+2 bps, riesgo 1 %, solo largo, llenado en apertura siguiente. Empieza siempre por aquí para conocer templateId y datasetId.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "wata_lab_run",
      title: "Ejecutar experimento del Laboratorio",
      description:
        "Ejecuta una estrategia en el harness del Laboratorio sobre el tramo en muestra (IS, primeras 70 % velas) y guarda el experimento en el historial con su inputHash. Indica templateId (plantilla existente con un params válido) o source (código wrun-ts nuevo con onBar(); ejecución por defecto: stop de seguridad 4 % y caída máxima 20 %). Devuelve métricas IS, avisos, id del experimento y las últimas operaciones. El OOS queda congelado hasta wata_lab_reveal_oos.",
      inputSchema: {
        type: "object",
        properties: {
          templateId: {
            type: "string",
            description: "Id de plantilla (p. ej. cruce-emas-2atr). Alternativa a source.",
          },
          source: {
            type: "string",
            description: "Código wrun-ts nuevo de la estrategia. Alternativa a templateId.",
          },
          name: { type: "string", description: "Nombre legible para una estrategia con source." },
          strategyId: {
            type: "string",
            description: "Id estable opcional para una estrategia con source.",
          },
          strategyVersion: {
            type: "string",
            description: "Versión opcional para una estrategia con source (por defecto 0.1.0).",
          },
          params: {
            type: "object",
            description:
              "Valores de parámetros: { \"rapida\": 20, \"lenta\": 50 }. Si faltan, se usan los valores por defecto.",
          },
          datasetId: {
            type: "string",
            description: "Dataset del Laboratorio (ver wata_lab_templates). Por defecto el demo.",
          },
          tradeLimit: {
            type: "integer",
            minimum: 1,
            maximum: 50,
            description: "Operaciones cerradas a devolver en la respuesta (por defecto 10).",
          },
        },
      },
    },
    {
      name: "wata_lab_results",
      title: "Historial y ranking del Laboratorio",
      description:
        "Devuelve los experimentos guardados en el Laboratorio con sus métricas IS, avisos y estado OOS (el OOS solo incluye métricas si ya fue revelado). Ordena por la métrica indicada (por defecto returnPct) y permite filtrar por datasetId y templateId. Úsala para comparar variantes y decidir la siguiente hipótesis.",
      inputSchema: {
        type: "object",
        properties: {
          datasetId: { type: "string", description: "Filtra por dataset." },
          templateId: { type: "string", description: "Filtra por plantilla." },
          metric: {
            type: "string",
            enum: [
              "returnPct",
              "maxDrawdownPct",
              "profitFactor",
              "sharpe",
              "winRatePct",
              "expectancyR",
              "trades",
            ],
            description: "Métrica IS de ordenación (por defecto returnPct).",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 100,
            description: "Máximo de experimentos a devolver (20 por defecto).",
          },
          includeSource: {
            type: "boolean",
            description: "Incluye el código wrun-ts completo de cada estrategia.",
          },
        },
      },
    },
    {
      name: "wata_lab_reveal_oos",
      title: "Revelar OOS del Laboratorio (una vez)",
      description:
        "Evalúa el tramo fuera de muestra (OOS, últimas 30 % velas) de un experimento guardado y lo fija en su registro. Solo se puede revelar una vez por experimento: un segundo intento devuelve error. Devuelve las métricas OOS y el experimento actualizado.",
      inputSchema: {
        type: "object",
        properties: {
          experimentId: {
            type: "string",
            description:
              "Id del experimento (completo o prefijo único de al menos 8 caracteres) devuelto por wata_lab_run o wata_lab_results.",
          },
        },
        required: ["experimentId"],
      },
    },
  ];
}

function toolOk(value) {
  const text = JSON.stringify(value, null, 2) ?? "{}";
  const result = { content: [{ type: "text", text }], isError: false };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    result.structuredContent = value;
  }
  return result;
}

function toolError(message) {
  return { content: [{ type: "text", text: message }], isError: true };
}

function createServer(runner) {
  const handlers = {
    wata_lab_templates: (args) => runner.tools.templates(args),
    wata_lab_run: (args) => runner.tools.run(args),
    wata_lab_results: (args) => runner.tools.results(args),
    wata_lab_reveal_oos: (args) => runner.tools.revealOos(args),
  };
  const instructions = [
    "Servidor MCP headless del Laboratorio de WATATRADING (modo VPS).",
    "Ejecuta el mismo motor y harness que la app (IS/OOS 70/30, costes 5+1+2 bps, riesgo 1 %, solo largo, llenado en apertura siguiente) sin necesitar la app abierta.",
    "- Empieza por wata_lab_templates para ver plantillas, datasets disponibles y reglas.",
    "- wata_lab_run ejecuta una plantilla (templateId) o código wrun-ts (source) y guarda el experimento con su inputHash.",
    "- wata_lab_results ordena y filtra el historial; el OOS solo incluye métricas si está revelado.",
    "- wata_lab_reveal_oos evalúa el fuera de muestra una sola vez por experimento.",
    `- Los experimentos se guardan en ${runner.experimentsDir} (archivos <id>.json). Impórtalos en Historial y ranking de la app para verlos.`,
  ].join("\n");

  function initializeResult(message) {
    const requested = message?.params?.protocolVersion;
    const protocol = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : DEFAULT_PROTOCOL_VERSION;
    return {
      protocolVersion: protocol,
      capabilities: { tools: {} },
      serverInfo: {
        name: "wattatrading-lab",
        title: "WATATRADING Laboratorio (headless)",
        version: SERVER_VERSION,
      },
      instructions,
    };
  }

  async function toolsCall(message) {
    const params = message?.params;
    const name =
      typeof params?.name === "string" && params.name.trim() ? params.name.trim() : null;
    if (!name) return { error: [-32602, "Falta params.name."] };
    if (!Object.prototype.hasOwnProperty.call(handlers, name)) {
      return { error: [-32602, `Herramienta desconocida: ${name}`] };
    }
    const rawArgs = params?.arguments;
    if (rawArgs !== undefined && rawArgs !== null && (typeof rawArgs !== "object" || Array.isArray(rawArgs))) {
      return { error: [-32602, "params.arguments debe ser un objeto."] };
    }
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
    try {
      const value = await handlers[name](args);
      return { ok: toolOk(value) };
    } catch (error) {
      return { ok: toolError(error instanceof Error ? error.message : String(error)) };
    }
  }

  async function handleMessage(message) {
    if (!message || typeof message !== "object" || Array.isArray(message)) {
      return rpcError(null, -32600, "Mensaje JSON-RPC inválido");
    }
    const method = typeof message.method === "string" ? message.method : null;
    const hasId = Object.prototype.hasOwnProperty.call(message, "id");
    const id = hasId ? message.id : null;
    if (!method) {
      return hasId ? null : rpcError(null, -32600, "Mensaje JSON-RPC inválido");
    }
    if (method.startsWith("notifications/")) return null;
    let outcome;
    switch (method) {
      case "initialize":
        outcome = { ok: initializeResult(message) };
        break;
      case "ping":
        outcome = { ok: {} };
        break;
      case "tools/list":
        outcome = { ok: { tools: toolDefs() } };
        break;
      case "tools/call":
        outcome = await toolsCall(message);
        break;
      case "resources/list":
        outcome = { ok: { resources: [] } };
        break;
      case "resources/templates/list":
        outcome = { ok: { resourceTemplates: [] } };
        break;
      case "logging/setLevel":
        outcome = { ok: {} };
        break;
      default:
        outcome = { error: [-32601, `Método no soportado: ${method}`] };
    }
    if (!hasId) return null;
    if (outcome.error) return rpcError(id, outcome.error[0], outcome.error[1]);
    return { jsonrpc: "2.0", id, result: outcome.ok };
  }

  return { handleMessage };
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function runServer(runner) {
  const server = createServer(runner);
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const write = (value) => {
    process.stdout.write(`${JSON.stringify(value)}\n`);
  };
  console.error(
    `WATATRADING Laboratorio headless · motor ${LAB_ENGINE_VERSION} · experimentos en ${runner.experimentsDir}`,
  );
  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      write(rpcError(null, -32700, "JSON inválido"));
      continue;
    }
    try {
      const response = await server.handleMessage(message);
      if (response) write(response);
    } catch (error) {
      console.error(`Error interno: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
      if (message && typeof message === "object" && Object.prototype.hasOwnProperty.call(message, "id")) {
        write(rpcError(message.id, -32603, "Error interno del servidor."));
      }
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const dataDir = resolveDataDir(options.dataDir);
  const datasetsDir = options.datasetsDir ? path.resolve(options.datasetsDir) : dataDir;
  const runner = createRunner({ dataDir, datasetsDir });
  await runServer(runner);
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
