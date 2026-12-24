#!/usr/bin/env node
/**
 * Runner headless del Laboratorio.
 *
 * Usa el mismo motor que la app (`src/lib/lab/engine`) sobre los datasets
 * congelados del historial local, escribe `lab/experiments/<exp-id>/` y deja
 * la curva de capital en `lab/cache/runs/<exp-id>/equity.csv` (ignorado por git).
 *
 * Uso: npx tsx scripts/lab-run.mjs --strategy <id> [opciones]
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runLab } from "../src/lib/lab/engine/index.ts";
import { makeExecution, templateDatasetError } from "../src/lib/lab/harness.ts";
import { LAB_TEMPLATES, getLabTemplate } from "../src/lib/lab/templates.ts";

const APP_VERSION = "0.4.0";
const ENGINE_VERSION = "0.3.0";
const TRADE_COLUMNS = [
  "entryTime",
  "exitTime",
  "side",
  "qty",
  "entryPrice",
  "exitPrice",
  "stopPrice",
  "riskAmount",
  "pnl",
  "pnlR",
  "fees",
  "exitReason",
  "sizedDown",
];

const USAGE = `Runner headless del Laboratorio de WATATRADING.

Uso:
  npx tsx scripts/lab-run.mjs --strategy <id> [opciones]

Opciones:
  --strategy <id>            Estrategia: ${LAB_TEMPLATES.map((template) => template.id).join(" | ")} (obligatorio)
  --dataset <id>             Id exacto del dataset; si se omite, el más reciente que coincida con los filtros
  --exchange <nombre>        Filtro de exchange (por defecto binance; candlreplay en Tokyo Fix)
  --symbol <par>             Filtro de símbolo (por defecto BTCUSDT; USDJPY en Tokyo Fix)
  --interval <intervalo>     Filtro de intervalo (por defecto 1h; 5m en Tokyo Fix)
  --params '<json>'          Overrides de parámetros, por ejemplo '{"rapida":15}'
  --kind is|oos|both         Tramo a evaluar (por defecto both)
  --data-dir <ruta>          Carpeta de datos de la app (por defecto WATTATRADING_DATA_DIR o %APPDATA%)
  --help                     Muestra esta ayuda

Salida:
  lab/experiments/<exp-id>/experiment.json
  lab/experiments/<exp-id>/trades.json
  lab/cache/runs/<exp-id>/equity.csv
`;

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function parseArgs(argv) {
  const options = {
    strategy: null,
    dataset: null,
    exchange: null,
    symbol: null,
    interval: null,
    params: null,
    kind: "both",
    dataDir: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      throw new Error(`Argumento no reconocido: ${arg}. Usa --help para ver las opciones.`);
    }
    const equals = arg.indexOf("=");
    const key = equals >= 0 ? arg.slice(0, equals) : arg;
    let value;
    if (equals >= 0) {
      value = arg.slice(equals + 1);
    } else {
      if (i + 1 >= argv.length) throw new Error(`Falta el valor de ${key}.`);
      value = argv[i + 1];
      i += 1;
    }
    switch (key) {
      case "--strategy":
        options.strategy = value;
        break;
      case "--dataset":
        options.dataset = value;
        break;
      case "--exchange":
        options.exchange = value;
        break;
      case "--symbol":
        options.symbol = value;
        break;
      case "--interval":
        options.interval = value;
        break;
      case "--params":
        options.params = value;
        break;
      case "--kind":
        options.kind = value;
        break;
      case "--data-dir":
        options.dataDir = value;
        break;
      default:
        throw new Error(`Opción desconocida: ${key}. Usa --help para ver las opciones.`);
    }
  }
  return options;
}

function resolveDataDir(explicit) {
  if (explicit) return path.resolve(explicit);
  if (process.env.WATTATRADING_DATA_DIR) return path.resolve(process.env.WATTATRADING_DATA_DIR);
  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(appData, "com.wattatrading.desktop");
}

function noHistoryMessage(dataDir) {
  return `No hay historial del Laboratorio en ${dataDir}. Sincroniza un dataset desde la app.`;
}

function resolveParams(template, rawParams) {
  const params = {};
  for (const param of template.params) params[param.name] = param.value;
  if (rawParams === null) return params;

  let overrides;
  try {
    overrides = JSON.parse(rawParams);
  } catch (error) {
    throw new Error(
      `--params debe ser un JSON válido, por ejemplo '{"${template.params[0]?.name ?? "param"}":${template.params[0]?.value ?? 1}}'. Detalle: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (overrides === null || typeof overrides !== "object" || Array.isArray(overrides)) {
    throw new Error('--params debe ser un objeto JSON, por ejemplo \'{"rapida":15}\'.');
  }
  const validNames = template.params.map((param) => param.name);
  for (const [name, value] of Object.entries(overrides)) {
    const param = template.params.find((item) => item.name === name);
    if (!param) {
      throw new Error(
        `Parámetro desconocido para ${template.id}: "${name}". Válidos: ${validNames.join(", ")}.`,
      );
    }
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`El parámetro "${name}" debe ser un número (recibido: ${JSON.stringify(value)}).`);
    }
    if (value < param.min || value > param.max) {
      throw new Error(
        `El parámetro "${name}" está fuera de rango: ${value} (mínimo ${param.min}, máximo ${param.max}).`,
      );
    }
    params[name] = value;
  }
  return params;
}

function selectDataset(registry, options, registryPath) {
  const datasets = Array.isArray(registry?.datasets) ? registry.datasets : [];
  if (options.dataset) {
    const exact = datasets.find((dataset) => dataset.id === options.dataset);
    if (!exact) {
      throw new Error(
        `No se encontró el dataset "${options.dataset}" en el registro del Laboratorio (${registryPath}).`,
      );
    }
    return exact;
  }
  const exchange = options.exchange.toLowerCase();
  const symbol = options.symbol.toLowerCase();
  const interval = options.interval.toLowerCase();
  const matches = datasets.filter(
    (dataset) =>
      String(dataset.exchange ?? "").toLowerCase() === exchange &&
      String(dataset.symbol ?? "").toLowerCase() === symbol &&
      String(dataset.interval ?? "").toLowerCase() === interval,
  );
  if (matches.length === 0) {
    throw new Error(
      `No hay ningún dataset de ${options.exchange}/${options.symbol}/${options.interval} en el registro del Laboratorio. Sincroniza uno desde la app.`,
    );
  }
  matches.sort(
    (a, b) =>
      (Number(b.last) || 0) - (Number(a.last) || 0) || String(a.id).localeCompare(String(b.id)),
  );
  return matches[0];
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

function buildExecution(template) {
  return makeExecution(template);
}

function rulesetFor(template) {
  return template.family === "tokio-fix" ? "lab-rules-v3" : "lab-rules-v1";
}

function makeTradesDoc(trades) {
  const rows = trades.map((trade) => [
    new Date(trade.entryTime * 1000).toISOString(),
    new Date(trade.exitTime * 1000).toISOString(),
    trade.side,
    trade.qty,
    trade.entryPrice,
    trade.exitPrice,
    trade.stopPrice,
    trade.riskAmount,
    trade.pnl,
    trade.pnlR,
    trade.fees,
    trade.exitReason,
    trade.sizedDown,
  ]);
  return { schemaVersion: 1, columns: TRADE_COLUMNS, rows };
}

function makeEquityCsv(bars, run, tradeFromBar) {
  const lines = ["bar,time,equity,drawdownPct"];
  for (let i = 0; i < run.equity.length; i += 1) {
    const bar = tradeFromBar + i;
    const time = new Date(bars.t[bar] * 1000).toISOString();
    lines.push(`${bar},${time},${run.equity[i]},${run.drawdownPct[i]}`);
  }
  return `${lines.join("\n")}\n`;
}

function fmtNumber(value, digits = 2) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toFixed(digits);
}

function fmtSigned(value, digits = 2) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
}

function printSummary(template, kind, expId, run, meta, n) {
  const metrics = run.metrics;
  const profitFactor = run.flags.includes("pf_infinite")
    ? "∞"
    : fmtNumber(metrics.profitFactor);
  const winRate = metrics.winRatePct === null ? "—" : `${fmtNumber(metrics.winRatePct)} %`;
  const lines = [
    "",
    `=== ${template.id} v${template.version} · ${kind.toUpperCase()} ===`,
    `Experimento: ${expId}`,
    `Dataset: ${meta.id} (${n} velas)`,
    `Velas evaluadas: ${metrics.bars}`,
    `Operaciones: ${metrics.trades}`,
    `Acierto: ${winRate}`,
    `PF: ${profitFactor}`,
    `Rentabilidad neta: ${fmtSigned(metrics.returnPct)} %`,
    `MaxDD: ${fmtNumber(metrics.maxDrawdownPct)} %`,
    `B&H neto: ${fmtSigned(metrics.buyHoldNetPct)} %`,
    `Flags: ${run.flags.length > 0 ? run.flags.join(", ") : "—"}`,
    `Warnings: ${run.warnings.length > 0 ? run.warnings.join(" | ") : "—"}`,
  ];
  console.log(lines.join("\n"));
}

async function runKind({ template, params, execution, bars, n, split, meta, codeSha256, kind, cwd }) {
  const tradeFromBar = kind === "is" ? 0 : split;
  const runBars =
    kind === "is"
      ? { t: bars.t.slice(0, split), o: bars.o.slice(0, split), h: bars.h.slice(0, split), l: bars.l.slice(0, split), c: bars.c.slice(0, split), v: bars.v.slice(0, split) }
      : bars;
  const input = {
    schemaVersion: 1,
    strategy: {
      id: template.id,
      version: template.version,
      source: template.source,
      params,
    },
    bars: runBars,
    execution,
    tradeFromBar,
  };

  const run = await runLab(input);
  const expId = `${template.id}-v${template.version}-${kind}-${run.inputHash.slice(0, 12)}`;

  const experimentDir = path.join(cwd, "lab", "experiments", expId);
  const cacheDir = path.join(cwd, "lab", "cache", "runs", expId);
  fs.mkdirSync(experimentDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });

  const tradesText = `${JSON.stringify(makeTradesDoc(run.trades), null, 2)}\n`;
  const tradesPath = path.join(experimentDir, "trades.json");
  fs.writeFileSync(tradesPath, tradesText, "utf8");
  const tradesSha256 = sha256Hex(Buffer.from(tradesText, "utf8"));

  const equityCsv = makeEquityCsv(runBars, run, tradeFromBar);
  fs.writeFileSync(path.join(cacheDir, "equity.csv"), equityCsv, "utf8");

  const now = new Date().toISOString();
  const experiment = {
    schemaVersion: 1,
    id: expId,
    kind,
    createdAt: now,
    strategy: { id: template.id, version: template.version, codeSha256 },
    engine: { name: "wata-lab-engine", version: ENGINE_VERSION, app: APP_VERSION, ruleset: rulesetFor(template) },
    dataset: {
      id: meta.id,
      exchange: meta.exchange,
      symbol: meta.symbol,
      interval: meta.interval,
      kind: meta.kind,
      from: meta.from,
      to: meta.to,
      bars: n,
      cutoffAt: meta.last,
      lastBarClosed: true,
      hash: meta.sha256,
      quality: meta.quality,
    },
    partition: {
      scheme: "70/30",
      isBars: split,
      oosBars: n - split,
      warmupBars: kind === "oos" ? split : 0,
      frozenAt: now,
      oosRevealedAt: null,
    },
    inputs: { params, execution, seed: null },
    inputHash: run.inputHash,
    metrics: run.metrics,
    flags: run.flags,
    warnings: run.warnings,
    artifacts: {
      trades: {
        path: `lab/experiments/${expId}/trades.json`,
        sha256: tradesSha256,
        count: run.trades.length,
      },
      equityCurve: {
        path: `lab/cache/runs/${expId}/equity.csv`,
        versioned: false,
      },
    },
    auditId: null,
  };
  fs.writeFileSync(
    path.join(experimentDir, "experiment.json"),
    `${JSON.stringify(experiment, null, 2)}\n`,
    "utf8",
  );

  printSummary(template, kind, expId, run, meta, n);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  if (!options.strategy) {
    throw new Error("Falta --strategy <id>. Usa --help para ver las opciones.");
  }
  if (!["is", "oos", "both"].includes(options.kind)) {
    throw new Error(`Tipo de ejecución inválido: "${options.kind}". Usa is, oos o both.`);
  }

  const template = getLabTemplate(options.strategy);
  if (!template) {
    throw new Error(
      `Estrategia desconocida: "${options.strategy}". Disponibles: ${LAB_TEMPLATES.map((item) => item.id).join(", ")}.`,
    );
  }
  const params = resolveParams(template, options.params);
  options.exchange ??= template.requiresDataset ? "candlreplay" : "binance";
  options.symbol ??= template.requiresDataset?.symbol ?? "BTCUSDT";
  options.interval ??= template.requiresDataset?.interval ?? "1h";

  const dataDir = resolveDataDir(options.dataDir);
  const registryPath = path.join(dataDir, "lab", "registry.json");
  if (!fs.existsSync(registryPath)) throw new Error(noHistoryMessage(dataDir));

  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
  } catch (error) {
    throw new Error(
      `No se pudo leer el registro del Laboratorio (${registryPath}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const meta = selectDataset(registry, options, registryPath);
  if (!meta || typeof meta.id !== "string" || typeof meta.sha256 !== "string") {
    throw new Error(`El registro del Laboratorio tiene un dataset inválido: ${registryPath}.`);
  }
  const datasetError = templateDatasetError(template, meta);
  if (datasetError) throw new Error(datasetError);

  const ndjsonPath = path.join(
    dataDir,
    "lab",
    "history",
    String(meta.exchange),
    String(meta.symbol),
    `${String(meta.interval)}.ndjson`,
  );
  if (!fs.existsSync(ndjsonPath)) throw new Error(noHistoryMessage(dataDir));

  const bytes = fs.readFileSync(ndjsonPath);
  const actualSha = sha256Hex(bytes);
  if (actualSha.toLowerCase() !== meta.sha256.toLowerCase()) {
    throw new Error(
      `El archivo de historial no coincide con su sha256 (se esperaba ${meta.sha256}, se obtuvo ${actualSha}).`,
    );
  }

  const bars = parseNdjson(bytes, ndjsonPath);
  const n = bars.t.length;
  const split = Math.floor(n * 0.7);
  if (split < 60 || n - split < 30) {
    throw new Error("Historial demasiado corto para partir 70/30.");
  }

  const execution = buildExecution(template);
  const codeSha256 = sha256Hex(Buffer.from(template.source, "utf8"));
  const cwd = process.cwd();
  const kinds = options.kind === "both" ? ["is", "oos"] : [options.kind];

  console.log(
    `Laboratorio · ${template.id} v${template.version} · dataset ${meta.id} · ${n} velas (${split} IS / ${n - split} OOS)`,
  );
  console.log(`Parámetros: ${JSON.stringify(params)}`);
  console.log(`Datos: ${dataDir}`);

  for (const kind of kinds) {
    await runKind({
      template,
      params,
      execution,
      bars,
      n,
      split,
      meta,
      codeSha256,
      kind,
      cwd,
    });
  }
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
