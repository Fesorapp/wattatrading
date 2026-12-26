/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
const RUNNER = path.join(ROOT, "scripts", "lab-mcp.mjs");

function runPlan(dataDir: string, messages: unknown[]): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", RUNNER, "--mcp", "--data-dir", dataDir],
      { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`runner salió con ${code}: ${stderr}`));
        return;
      }
      try {
        const lines = stdout
          .split(/\r?\n/)
          .filter((line) => line.trim().length > 0)
          .map((line) => JSON.parse(line));
        resolve(lines);
      } catch (error) {
        reject(new Error(`salida no JSON del runner: ${String(error)} · ${stdout.slice(0, 200)}`));
      }
    });
    for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`);
    child.stdin.end();
  });
}

test("runner headless: tools, persistencia compatible y OOS una sola vez", async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "wata-lab-headless-"));
  try {
    const first = await runPlan(dataDir, [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18" },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "wata_lab_templates", arguments: {} },
      },
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "wata_lab_run",
          arguments: { templateId: "cruce-emas-2atr", params: { rapida: 15, lenta: 45 }, tradeLimit: 2 },
        },
      },
    ]);

    assert.equal(first.length, 4);
    assert.equal(first[0].result.protocolVersion, "2025-06-18");
    const toolNames = first[1].result.tools.map((tool: any) => tool.name);
    assert.deepEqual(toolNames, [
      "wata_lab_templates",
      "wata_lab_run",
      "wata_lab_results",
      "wata_lab_reveal_oos",
    ]);

    const templates = first[2].result.structuredContent;
    assert.ok(templates.templates.some((template: any) => template.id === "cruce-emas-2atr"));
    assert.ok(templates.datasets.some((dataset: any) => dataset.demo === true && dataset.kind === "spot"));

    const run = first[3].result.structuredContent;
    assert.equal(run.experiment.origin, "mcp");
    assert.equal(run.experiment.templateId, "cruce-emas-2atr");
    assert.equal(run.experiment.oos.revealed, false);
    assert.ok(run.tradesTotal >= run.trades.length);
    const id = run.experiment.id;

    const files = readdirSync(path.join(dataDir, "lab", "experiments"));
    assert.deepEqual(files, [`${id}.json`]);
    const stored = JSON.parse(
      readFileSync(path.join(dataDir, "lab", "experiments", `${id}.json`), "utf8"),
    );
    assert.equal(stored.schemaVersion, 1);
    assert.equal(stored.id, id);

    const second = await runPlan(dataDir, [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "wata_lab_reveal_oos", arguments: { experimentId: id.slice(0, 8) } },
      },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "wata_lab_reveal_oos", arguments: { experimentId: id } },
      },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "wata_lab_results", arguments: { metric: "returnPct" } },
      },
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "wata_lab_run",
          arguments: { templateId: "cruce-emas-2atr", source: "function onBar() {}" },
        },
      },
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "wata_lab_results", arguments: { metric: "nope" } },
      },
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "wata_lab_run",
          arguments: { templateId: "cruce-emas-2atr", params: { rapida: 15, lenta: 45 } },
        },
      },
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "wata_lab_reveal_oos", arguments: { experimentId: id.slice(0, 4) } },
      },
    ]);

    const reveal = second[0].result.structuredContent;
    assert.equal(reveal.revealed, true);
    assert.equal(typeof reveal.revealedAt, "string");
    assert.equal(second[1].result.isError, true);
    assert.match(second[1].result.content[0].text, /ya se reveló/);

    const results = second[2].result.structuredContent;
    assert.equal(results.total, 1);
    assert.equal(results.experiments[0].oos.revealed, true);
    assert.equal(typeof results.experiments[0].oos.metrics.returnPct, "number");

    assert.equal(second[3].result.isError, true);
    assert.match(second[3].result.content[0].text, /no ambos/);

    assert.equal(second[4].result.isError, true);
    assert.match(second[4].result.content[0].text, /Métrica no válida/);

    const repeated = second[5].result.structuredContent;
    assert.equal(repeated.experiment.id, id);
    assert.equal(repeated.existed, true);
    assert.match(repeated.next, /ya se reveló/);
    assert.equal(readdirSync(path.join(dataDir, "lab", "experiments")).length, 1);

    assert.equal(second[6].result.isError, true);
    assert.match(second[6].result.content[0].text, /demasiado corto/);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
