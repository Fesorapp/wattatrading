#!/usr/bin/env node
// Publica una versión de WATATRADING en GitHub Releases.
//
//   1. Compila Windows (instalador NSIS + paquete firmado del actualizador) y
//      Android (APK release firmado con el keystore de siempre).
//   2. Genera los manifiestos:
//        latest.json         → lo lee el actualizador de Windows (tauri-plugin-updater).
//        latest-android.json → lo lee la app de Android para descargar el APK.
//   3. Crea un borrador de release, sube los archivos y lo publica.
//
// Uso:
//   npm run release                    compila, empaqueta y publica
//   npm run release -- --no-build      reutiliza los artefactos ya compilados
//   npm run release -- --no-publish    solo compila y prepara release-out/
//   npm run release -- --skip-android  publicación solo para Windows
//   npm run release -- --skip-windows  publicación solo para Android
//   npm run release -- --notes-file ruta.md   notas propias en lugar del CHANGELOG
//
// Requisitos:
//   - Clave de firma del actualizador: %USERPROFILE%\.tauri\wattatrading-updater.key
//     (y su contraseña en wattatrading-updater.pass), o las variables
//     TAURI_SIGNING_PRIVATE_KEY / TAURI_SIGNING_PRIVATE_KEY_PASSWORD.
//   - Credenciales de GitHub: GH_TOKEN / GITHUB_TOKEN, o el ayudante de
//     credenciales de git (git credential fill).
//   - Android: JAVA_HOME, ANDROID_HOME y NDK (si existen en F:\Android se usan
//     por defecto; en otra máquina exporta esas variables antes de ejecutar).

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OWNER = "Fesorapp";
const REPO = "wattatrading";
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const UPLOADS = `https://uploads.github.com/repos/${OWNER}/${REPO}`;
const DOWNLOAD_BASE = `https://github.com/${OWNER}/${REPO}/releases/download`;

const argv = process.argv.slice(2);
const flags = new Set(argv);
const NO_BUILD = flags.has("--no-build");
const NO_PUBLISH = flags.has("--no-publish");
const SKIP_ANDROID = flags.has("--skip-android");
const SKIP_WINDOWS = flags.has("--skip-windows");
const notesArgIndex = argv.indexOf("--notes-file");
const NOTES_FILE = notesArgIndex >= 0 ? argv[notesArgIndex + 1] : null;

function log(message) {
  console.log(`\n[release] ${message}`);
}

function fail(message) {
  console.error(`\n[release] ERROR: ${message}`);
  process.exit(1);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function run(command, args, env) {
  log(`$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: "inherit",
    env: env ?? process.env,
  });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) {
    fail(`El comando «${command} ${args.join(" ")}» terminó con código ${result.status}`);
  }
}

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function mb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

// --- Versión -----------------------------------------------------------------

const version = readJson(path.join(ROOT, "src-tauri", "tauri.conf.json")).version;
const packageVersion = readJson(path.join(ROOT, "package.json")).version;
const cargoToml = readFileSync(path.join(ROOT, "src-tauri", "Cargo.toml"), "utf8");
const cargoVersion = (cargoToml.match(/^version\s*=\s*"([^"]+)"/m) ?? [])[1];
if (packageVersion !== version || cargoVersion !== version) {
  fail(
    `Versiones distintas: tauri.conf.json=${version}, package.json=${packageVersion}, Cargo.toml=${cargoVersion}. Igualalas antes de publicar.`,
  );
}
const tag = `v${version}`;
log(`Versión ${version} (${tag})`);

// --- Firma de actualizaciones -------------------------------------------------

function resolveSigning() {
  let key = process.env.TAURI_SIGNING_PRIVATE_KEY;
  let password = process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
  const dir = path.join(homedir(), ".tauri");
  const keyFile = path.join(dir, "wattatrading-updater.key");
  const passFile = path.join(dir, "wattatrading-updater.pass");
  if (!key) {
    if (!existsSync(keyFile)) {
      fail(
        `No encuentro la clave de firma en ${keyFile}. Defínela en TAURI_SIGNING_PRIVATE_KEY o restaura el archivo (hace falta para publicar actualizaciones de Windows).`,
      );
    }
    key = readFileSync(keyFile, "utf8").trim();
  }
  if (password == null) {
    password = existsSync(passFile) ? readFileSync(passFile, "utf8").trim() : "";
  }
  return { key, password };
}

function windowsBuildEnv(signing) {
  const env = { ...process.env };
  delete env.CI;
  env.TAURI_SIGNING_PRIVATE_KEY = signing.key;
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = signing.password;
  return env;
}

// --- Entorno Android ----------------------------------------------------------

function androidBuildEnv() {
  const env = { ...process.env };
  delete env.CI;
  const sdkDefault = "F:\\Android\\Sdk";
  let ndkDefault = path.join(sdkDefault, "ndk", "28.2.13676358");
  const ndkRoot = path.join(sdkDefault, "ndk");
  if (!existsSync(ndkDefault) && existsSync(ndkRoot)) {
    const candidates = readdirSync(ndkRoot).sort();
    if (candidates.length > 0) {
      ndkDefault = path.join(ndkRoot, candidates[candidates.length - 1]);
    }
  }
  const defaults = {
    JAVA_HOME: "F:\\Android\\jdk-17",
    ANDROID_HOME: sdkDefault,
    ANDROID_SDK_ROOT: sdkDefault,
    NDK_HOME: ndkDefault,
    ANDROID_NDK_HOME: ndkDefault,
  };
  for (const [name, value] of Object.entries(defaults)) {
    if (!env[name] && existsSync(value)) env[name] = value;
  }
  if (!env.ANDROID_SDK_ROOT && env.ANDROID_HOME) env.ANDROID_SDK_ROOT = env.ANDROID_HOME;
  if (!env.NDK_HOME && env.ANDROID_NDK_HOME) env.NDK_HOME = env.ANDROID_NDK_HOME;
  if (!env.ANDROID_NDK_HOME && env.NDK_HOME) env.ANDROID_NDK_HOME = env.NDK_HOME;
  const prefix = [
    env.JAVA_HOME && path.join(env.JAVA_HOME, "bin"),
    env.ANDROID_HOME && path.join(env.ANDROID_HOME, "cmdline-tools", "latest", "bin"),
    env.ANDROID_HOME && path.join(env.ANDROID_HOME, "platform-tools"),
  ].filter((entry) => entry && existsSync(entry));
  const mergedPath = [...prefix, env.PATH ?? env.Path ?? ""].join(path.delimiter);
  env.PATH = mergedPath;
  env.Path = mergedPath;
  if (!env.JAVA_HOME && !SKIP_ANDROID) {
    log("Aviso: JAVA_HOME no está definido; el build de Android puede fallar.");
  }
  return env;
}

// --- Compilación --------------------------------------------------------------

const signing = resolveSigning();

if (!NO_BUILD && !SKIP_WINDOWS) {
  log("Compilando Windows (instalador NSIS + artefactos firmados del actualizador)…");
  run("cmd.exe", ["/d", "/s", "/c", "npm run app:build"], windowsBuildEnv(signing));
}

if (!NO_BUILD && !SKIP_ANDROID) {
  log("Compilando Android (APK release firmado)…");
  run(
    "cmd.exe",
    ["/d", "/s", "/c", "npx tauri android build --apk --target aarch64 --ci"],
    androidBuildEnv(),
  );
}

// --- Artefactos ---------------------------------------------------------------

const outDir = path.join(ROOT, "release-out");

function collectWindows() {
  const nsisDir = path.join(ROOT, "src-tauri", "target", "release", "bundle", "nsis");
  if (!existsSync(nsisDir)) fail(`No existe la carpeta del instalador: ${nsisDir}`);
  const files = readdirSync(nsisDir);
  const setupName = `WATATRADING_${version}_x64-setup.exe`;
  if (!files.includes(setupName)) {
    fail(`No encuentro ${setupName} en ${nsisDir}. ¿Se compiló esta versión?`);
  }
  // Tauri firma el propio instalador (.exe.sig) y el plugin del actualizador
  // sabe verificar e instalar ese .exe directamente; versiones antiguas del
  // bundler generaban además un .zip con el instalador dentro: si existe, se usa.
  const zipName = files.find(
    (name) =>
      name.startsWith(`WATATRADING_${version}_x64-setup`) && name.endsWith(".zip"),
  );
  const updaterName = zipName ?? setupName;
  const sigCandidates = zipName
    ? [`${zipName}.sig`, zipName.replace(/\.zip$/, ".sig")]
    : [`${setupName}.sig`];
  const sigName = sigCandidates.find((name) => files.includes(name));
  if (!sigName) {
    fail(
      `No encuentro la firma de ${updaterName} (${sigCandidates[0]}) en ${nsisDir}. Comprueba createUpdaterArtifacts y la clave de firma (TAURI_SIGNING_PRIVATE_KEY).`,
    );
  }
  const signature = readFileSync(path.join(nsisDir, sigName), "utf8").trim();
  if (!signature) fail(`La firma ${sigName} está vacía.`);
  return {
    setup: { name: setupName, path: path.join(nsisDir, setupName) },
    updater: { name: updaterName, path: path.join(nsisDir, updaterName) },
    zip: zipName ? { name: zipName, path: path.join(nsisDir, zipName) } : null,
    signature,
  };
}

function androidVersionCode() {
  const propsFile = path.join(ROOT, "src-tauri", "gen", "android", "app", "tauri.properties");
  if (existsSync(propsFile)) {
    const props = Object.fromEntries(
      readFileSync(propsFile, "utf8")
        .split(/\r?\n/)
        .filter((line) => line.includes("=") && !line.trim().startsWith("//") && !line.trim().startsWith("#"))
        .map((line) => {
          const index = line.indexOf("=");
          return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
        }),
    );
    if (
      props["tauri.android.versionName"] === version &&
      /^\d+$/.test(props["tauri.android.versionCode"] ?? "")
    ) {
      return Number(props["tauri.android.versionCode"]);
    }
  }
  const [major, minor, patch] = version.split(".").map((part) => Number(part) || 0);
  return major * 1_000_000 + minor * 1_000 + patch * 10;
}

function collectAndroid() {
  const apkSrc = path.join(
    ROOT,
    "src-tauri",
    "gen",
    "android",
    "app",
    "build",
    "outputs",
    "apk",
    "universal",
    "release",
    "app-universal-release.apk",
  );
  if (!existsSync(apkSrc)) {
    fail(
      `No encuentro el APK en ${apkSrc}. Compila Android (npx tauri android build --apk --target aarch64 --ci) o usa --skip-android.`,
    );
  }
  const name = `WATATRADING_${version}_android-arm64.apk`;
  return {
    apk: { name, path: apkSrc },
    versionCode: androidVersionCode(),
    sha256: sha256(apkSrc),
    size: statSync(apkSrc).size,
  };
}

// --- Notas de la versión ------------------------------------------------------

function changelogSection(forVersion) {
  const changelog = readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8").replace(/\r\n/g, "\n");
  const heading = new RegExp(`^## \\[${forVersion.replace(/\./g, "\\.")}\\][^\\n]*\\n`, "m");
  const match = heading.exec(changelog);
  if (!match) return null;
  const rest = changelog.slice(match.index + match[0].length);
  const next = rest.search(/^## \[/m);
  return (next >= 0 ? rest.slice(0, next) : rest).trim();
}

function stripInline(text) {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1");
}

function shorten(text, limit = 230) {
  const clean = stripInline(text).replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 120 ? lastSpace : limit).trimEnd()}…`;
}

function headingTitle(line) {
  return line
    .replace(/^###\s+/, "")
    .replace(/^(Añadido|Cambiado|Corregido|Eliminado|Seguridad|Deprecado)\s+—\s+/i, "")
    .replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, "");
}

/** Resumen corto para el diálogo de actualización dentro de la app. */
function summarizeNotes(section) {
  if (!section) return "";
  const lines = [];
  let bullets = 0;
  for (const raw of section.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("### ")) {
      lines.push(`### ${shorten(headingTitle(line), 80)}`);
      continue;
    }
    if (/^[-*]\s+/.test(line) && !/^\s+[-*]\s+/.test(raw)) {
      if (bullets >= 10) continue;
      lines.push(`- ${shorten(line.replace(/^[-*]\s+/, ""))}`);
      bullets += 1;
    }
  }
  return lines.join("\n");
}

/** Mejoras principales para el aviso de la app: los subtítulos `###` del resumen. */
function collectHighlights(summary) {
  if (!summary) return [];
  const lines = summary.split("\n");
  const headings = [];
  for (const line of lines) {
    if (!line.startsWith("### ")) continue;
    const title = shorten(line.slice(4), 80);
    if (title && !headings.includes(title)) headings.push(title);
    if (headings.length >= 4) break;
  }
  if (headings.length > 0) return headings;
  // Sin subtítulos (p. ej. notas propias en texto plano): primeros puntos.
  const fallback = [];
  for (const line of lines) {
    const text = line.startsWith("- ") ? line.slice(2) : line.startsWith("### ") ? line.slice(4) : line;
    const clean = shorten(text, 80);
    if (!clean) continue;
    fallback.push(clean);
    if (fallback.length >= 3) break;
  }
  return fallback;
}

const changelogNotes = changelogSection(version);
const notesSource = NOTES_FILE
  ? readFileSync(path.resolve(ROOT, NOTES_FILE), "utf8").trim()
  : changelogNotes;
if (!notesSource) {
  fail(
    `No hay notas para la versión ${version}: añade la sección ## [${version}] al CHANGELOG.md o usa --notes-file.`,
  );
}
const shortNotes = NOTES_FILE ? summarizeNotes(notesSource) || notesSource.slice(0, 1200) : summarizeNotes(notesSource);
const highlights = collectHighlights(shortNotes);

// --- Preparar release-out -----------------------------------------------------

mkdirSync(outDir, { recursive: true });
const pubDate = new Date().toISOString();
const assets = [];
const checksums = [];
let latestJson = null;
let latestAndroidJson = null;

let win = null;
if (!SKIP_WINDOWS) {
  win = collectWindows();
  copyFileSync(win.setup.path, path.join(outDir, win.setup.name));
  const url = `${DOWNLOAD_BASE}/${tag}/${encodeURIComponent(win.updater.name)}`;
  latestJson = {
    version,
    notes: shortNotes,
    highlights,
    pub_date: pubDate,
    platforms: {
      "windows-x86_64": {
        signature: win.signature,
        url,
      },
    },
  };
  writeFileSync(path.join(outDir, "latest.json"), `${JSON.stringify(latestJson, null, 2)}\n`);
  assets.push({ name: win.setup.name, path: win.setup.path });
  if (win.zip) {
    copyFileSync(win.zip.path, path.join(outDir, win.zip.name));
    assets.push({ name: win.zip.name, path: win.zip.path });
  }
  checksums.push([sha256(win.setup.path), win.setup.name]);
  assets.push({ name: "latest.json", path: path.join(outDir, "latest.json") });
}

let android = null;
if (!SKIP_ANDROID) {
  android = collectAndroid();
  copyFileSync(android.apk.path, path.join(outDir, android.apk.name));
  const url = `${DOWNLOAD_BASE}/${tag}/${encodeURIComponent(android.apk.name)}`;
  latestAndroidJson = {
    version,
    versionCode: android.versionCode,
    notes: shortNotes,
    highlights,
    pubDate,
    sha256: android.sha256,
    size: android.size,
    url,
  };
  writeFileSync(
    path.join(outDir, "latest-android.json"),
    `${JSON.stringify(latestAndroidJson, null, 2)}\n`,
  );
  assets.push({ name: android.apk.name, path: android.apk.path });
  checksums.push([android.sha256, android.apk.name]);
  assets.push({ name: "latest-android.json", path: path.join(outDir, "latest-android.json") });
}

// --- Cuerpo de la release en GitHub -------------------------------------------

function buildReleaseBody() {
  const sections = [];
  sections.push(`# WATATRADING ${tag}`);
  sections.push(
    `Nueva versión de WATATRADING: terminal de trading de escritorio para Windows de 64 bits y app para Android (arm64), hecha con Tauri 2, React 19 y Rust.`,
  );

  sections.push("## Descarga e instalación");
  if (win) {
    sections.push(
      [
        "### Windows (64 bits)",
        "",
        `1. Descarga \`${win.setup.name}\` (${mb(statSync(win.setup.path).size)}) de la sección **Assets**.`,
        "2. Ejecuta el instalador (NSIS). Es autónomo: no hace falta Node.js, Rust ni conexión a un servidor externo.",
        "3. **SmartScreen:** el instalador no está firmado con un certificado de código, así que Windows puede mostrar «Windows protegió tu equipo». Elige **Más información → Ejecutar de todas formas**.",
        "4. **Actualizaciones:** esta versión ya busca versiones nuevas al abrirse (y en **Cuenta y sincronización → Buscar actualizaciones**) y las instala sola con el botón **Actualizar** de la barra de título.",
      ].join("\n"),
    );
  }
  if (android) {
    sections.push(
      [
        "### Android (arm64)",
        "",
        `1. Descarga \`${android.apk.name}\` (${mb(android.size)}) de la sección **Assets**.`,
        "2. Ábrelo en el móvil y permite instalar apps desconocidas para el navegador o el gestor de archivos cuando Android lo pida.",
        "3. **Actualizaciones:** la app avisa cuando hay una versión nueva, descarga el APK y abre el instalador de Android para que pulses «Instalar». La primera vez Android pedirá permitir «Instalar apps desconocidas» para WATATRADING.",
      ].join("\n"),
    );
  }
  sections.push(
    "**Primera vez con actualizaciones automáticas:** la versión 0.2.0 no traía actualizador; para pasar de la 0.2.0 a esta hay que instalar una vez a mano. A partir de esta versión, las siguientes llegan solas en Windows y con un aviso en Android.",
  );

  sections.push(
    ["## SHA-256", "", "```", ...checksums.map(([hash, name]) => `${hash}  ${name}`), "```"].join(
      "\n",
    ),
  );

  sections.push("## Novedades de esta versión");
  sections.push(notesSource);

  sections.push(
    "Más detalles en [CHANGELOG.md](https://github.com/Fesorapp/wattatrading/blob/main/CHANGELOG.md) y próximos pasos en [ROADMAP.md](https://github.com/Fesorapp/wattatrading/blob/main/ROADMAP.md).",
  );
  sections.push(
    "## Licencia\n\nCódigo bajo **AGPL-3.0-only** (ver `LICENSE.txt`). Los datos de mercado son informativos y las órdenes se simulan sobre el efectivo de la cartera local; Wattatrading no está afiliado a Yahoo ni a TradingView.",
  );
  return sections.join("\n\n");
}

// --- Publicar en GitHub -------------------------------------------------------

async function resolveToken() {
  const envToken = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (envToken) return envToken.trim();
  const result = spawnSync("git", ["credential", "fill"], {
    cwd: ROOT,
    input: "protocol=https\nhost=github.com\n\n",
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (result.status === 0 && result.stdout) {
    const line = result.stdout.split(/\r?\n/).find((entry) => entry.startsWith("password="));
    if (line) return line.slice("password=".length);
  }
  fail(
    "Sin credenciales de GitHub: define GH_TOKEN (con permiso sobre el repo) o inicia sesión con git para que el ayudante de credenciales las guarde.",
  );
}

async function github(token, method, url, body, contentType) {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "wattatrading-release",
      ...(contentType ? { "Content-Type": contentType } : {}),
    },
    body,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Respuesta no JSON: se conserva el texto para el mensaje de error.
  }
  if (!response.ok) {
    fail(
      `GitHub ${method} ${url} → ${response.status}: ${(json && (json.message || json.error)) || text.slice(0, 300)}`,
    );
  }
  return json;
}

async function publish() {
  const token = await resolveToken();
  const releaseBody = buildReleaseBody();

  // Reutiliza un borrador de la misma etiqueta si quedó de un intento anterior.
  const releases = await github(
    token,
    "GET",
    `${API}/releases?per_page=50`,
  );
  let release = (releases ?? []).find((entry) => entry.draft && entry.tag_name === tag) ?? null;
  if (!release) {
    const published = (releases ?? []).find((entry) => !entry.draft && entry.tag_name === tag);
    if (published) {
      fail(
        `Ya existe la release ${tag} publicada (${published.html_url}). Sube la versión en tauri.conf.json, package.json y Cargo.toml antes de publicar otra.`,
      );
    }
    log(`Creando borrador de release ${tag}…`);
    release = await github(
      token,
      "POST",
      `${API}/releases`,
      JSON.stringify({
        tag_name: tag,
        target_commitish: "main",
        name: `WATATRADING ${tag}`,
        body: releaseBody,
        draft: true,
        prerelease: false,
      }),
      "application/json",
    );
  } else {
    log(`Reutilizando el borrador existente de ${tag}…`);
    await github(
      token,
      "PATCH",
      `${API}/releases/${release.id}`,
      JSON.stringify({ name: `WATATRADING ${tag}`, body: releaseBody }),
      "application/json",
    );
    // Quita archivos previos con el mismo nombre antes de volver a subirlos.
    const existingAssets = await github(token, "GET", `${API}/releases/${release.id}/assets`);
    for (const asset of existingAssets ?? []) {
      if (assets.some((entry) => entry.name === asset.name)) {
        log(`Eliminando archivo previo ${asset.name}…`);
        await github(token, "DELETE", `${API}/releases/assets/${asset.id}`);
      }
    }
  }

  for (const asset of assets) {
    const data = readFileSync(asset.path);
    log(`Subiendo ${asset.name} (${mb(data.length)})…`);
    const uploadUrl = `${UPLOADS}/releases/${release.id}/assets?name=${encodeURIComponent(asset.name)}`;
    const response = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/octet-stream",
        "Content-Length": String(data.length),
        "User-Agent": "wattatrading-release",
      },
      body: data,
    });
    if (!response.ok) {
      const text = await response.text();
      fail(`No se pudo subir ${asset.name} → ${response.status}: ${text.slice(0, 300)}`);
    }
  }

  log("Publicando la release…");
  const published = await github(
    token,
    "PATCH",
    `${API}/releases/${release.id}`,
    JSON.stringify({ draft: false }),
    "application/json",
  );
  log(`Release publicada: ${published.html_url}`);
}

// --- Resumen ------------------------------------------------------------------

log("Resumen:");
for (const asset of assets) {
  console.log(`  - ${asset.name} (${mb(statSync(asset.path).size)})`);
}
if (latestJson) {
  console.log(
    `  · latest.json → Windows ${latestJson.version} (${latestJson.platforms["windows-x86_64"].url})`,
  );
}
if (latestAndroidJson) {
  console.log(
    `  · latest-android.json → Android ${latestAndroidJson.version} (versionCode ${latestAndroidJson.versionCode}, ${latestAndroidJson.sha256.slice(0, 16)}…)`,
  );
}
console.log(`  Carpeta local: ${outDir}`);

if (NO_PUBLISH) {
  log("--no-publish: no se ha tocado GitHub. Ejecuta sin esa opción (o con --no-build) para publicar.");
} else {
  await publish();
  log("Hecho. Comprueba la página de Releases en GitHub.");
}
