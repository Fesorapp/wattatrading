/**
 * Creador de estrategias local del Laboratorio: modelo editable, validación
 * y generador de código wrun-ts. Una estrategia local es una configuración
 * (entrada RSI o cruce de medias, filtro de tendencia, salida por objetivo,
 * señal o tiempo, stop de seguridad y tamaño por riesgo o por margen ×
 * apalancamiento) que se convierte en un `LabTemplate` ejecutable con el
 * mismo motor que las plantillas.
 */
import { LAB_LIMITS } from "./engine/core.ts";
import type { LabExecution, LabSizing } from "./engine/types.ts";
import type { LabTemplate, LabTemplateExecution } from "./templates.ts";

export const LOCAL_STRATEGY_VERSION = "0.1.0";
export const LOCAL_STRATEGY_ID_PREFIX = "local-";

export type LocalEntryKind = "rsi" | "ma_cross";
export type LocalRsiMode = "below" | "cross_up" | "cross_down";
export type LocalMaKind = "ema" | "sma";
export type LocalTrendFilter = "none" | "ema" | "sma";
export type LocalTargetMode = "price" | "margin";

export interface LocalStrategyConfig {
  name: string;
  description: string;
  entry: {
    kind: LocalEntryKind;
    rsiPeriod: number;
    rsiLevel: number;
    rsiMode: LocalRsiMode;
    /** Nivel de sobrecompra para el corto cuando side = "both". */
    rsiShortLevel: number;
    maKind: LocalMaKind;
    maFast: number;
    maSlow: number;
    trend: LocalTrendFilter;
    trendPeriod: number;
  };
  side: "long" | "both";
  exit: {
    targetEnabled: boolean;
    targetMode: LocalTargetMode;
    targetValue: number;
    stopPct: number;
    exitOnSignal: boolean;
    rsiExitLevel: number;
    /** 0 = sin límite de velas. */
    maxBars: number;
  };
  sizing:
    | { mode: "risk"; riskPct: number }
    | { mode: "margin"; capitalPct: number; leverage: number };
  execution: {
    initialCapital: number;
    maxDrawdownPercent: number;
    commissionBps: number;
    halfSpreadBps: number;
    slippageBps: number;
  };
}

export interface LocalStrategyMoneySummary {
  capital: number;
  margin: number | null;
  notional: number | null;
  leverage: number | null;
  riskAmount: number;
  riskPct: number;
  targetPricePct: number | null;
  targetAmount: number | null;
  targetMarginPct: number | null;
  rewardRisk: number | null;
}

export function defaultLocalStrategyConfig(): LocalStrategyConfig {
  return {
    name: "Reversión RSI 10x",
    description: "Compra cuando el RSI(14) toca sobreventa (30), con margen del 5 % a 10x, stop del 3 % y objetivo del 50 % sobre el margen.",
    entry: {
      kind: "rsi",
      rsiPeriod: 14,
      rsiLevel: 30,
      rsiMode: "below",
      rsiShortLevel: 70,
      maKind: "ema",
      maFast: 20,
      maSlow: 50,
      trend: "none",
      trendPeriod: 200,
    },
    side: "long",
    exit: {
      targetEnabled: true,
      targetMode: "margin",
      targetValue: 50,
      stopPct: 3,
      exitOnSignal: false,
      rsiExitLevel: 70,
      maxBars: 0,
    },
    sizing: { mode: "margin", capitalPct: 5, leverage: 10 },
    execution: {
      initialCapital: LAB_LIMITS.defaultCapital,
      maxDrawdownPercent: 20,
      commissionBps: 5,
      halfSpreadBps: 1,
      slippageBps: 2,
    },
  };
}

/** Porcentaje de precio que debe moverse la posición para llegar al objetivo. */
export function localTargetPricePct(config: LocalStrategyConfig): number | null {
  if (!config.exit.targetEnabled) return null;
  if (!Number.isFinite(config.exit.targetValue) || config.exit.targetValue <= 0) return null;
  if (config.exit.targetMode === "price") return config.exit.targetValue;
  if (config.sizing.mode !== "margin") return null;
  if (!Number.isFinite(config.sizing.leverage) || config.sizing.leverage <= 0) return null;
  const pricePct = config.exit.targetValue / config.sizing.leverage;
  return Number.isFinite(pricePct) ? pricePct : null;
}

/** Comprueba la configuración y devuelve los errores en español (vacío = válida). */
export function validateLocalStrategyConfig(config: LocalStrategyConfig): string[] {
  const errors: string[] = [];
  const name = config.name.trim();
  if (name.length < 1) errors.push("Ponle un nombre a la estrategia.");
  if (name.length > 80) errors.push("El nombre no puede superar 80 caracteres.");
  if (config.description.length > 400) errors.push("La descripción no puede superar 400 caracteres.");

  const e = config.entry;
  const isInt = (value: number) => Number.isInteger(value) && Number.isFinite(value);
  const inRange = (value: number, min: number, max: number) =>
    Number.isFinite(value) && value >= min && value <= max;

  if (e.kind === "rsi") {
    if (!isInt(e.rsiPeriod) || !inRange(e.rsiPeriod, 2, 50)) {
      errors.push("Periodo del RSI: entero entre 2 y 50.");
    }
    if (!inRange(e.rsiLevel, 1, 99)) {
      errors.push("Nivel de sobreventa: entre 1 y 99.");
    }
    if (config.side === "both" && (!inRange(e.rsiShortLevel, 1, 99) || e.rsiShortLevel <= e.rsiLevel)) {
      errors.push("Nivel de sobrecompra: entre 1 y 99 y mayor que el de sobreventa.");
    }
  } else {
    if (!isInt(e.maFast) || !inRange(e.maFast, 2, 200)) {
      errors.push("Media rápida: entera entre 2 y 200.");
    }
    if (!isInt(e.maSlow) || !inRange(e.maSlow, 3, 400)) {
      errors.push("Media lenta: entera entre 3 y 400.");
    }
    if (isInt(e.maFast) && isInt(e.maSlow) && e.maFast >= e.maSlow) {
      errors.push("La media rápida debe ser menor que la lenta.");
    }
    if (e.maKind !== "ema" && e.maKind !== "sma") {
      errors.push("Tipo de media no válido.");
    }
  }
  if (e.trend !== "none" && (!isInt(e.trendPeriod) || !inRange(e.trendPeriod, 2, 400))) {
    errors.push("Periodo del filtro de tendencia: entero entre 2 y 400.");
  }

  const x = config.exit;
  if (!inRange(x.stopPct, 0.1, 50)) {
    errors.push("Stop de seguridad: entre 0,1 y 50 % de precio.");
  }
  if (x.targetEnabled) {
    if (!(Number.isFinite(x.targetValue) && x.targetValue > 0)) {
      errors.push("Objetivo: debe ser mayor que cero.");
    } else if (x.targetMode === "price") {
      if (x.targetValue >= 100) errors.push("Objetivo en % de precio: menor que 100 %.");
    } else {
      if (config.sizing.mode !== "margin") {
        errors.push("El objetivo en % del margen necesita tamaño por margen × apalancamiento.");
      } else {
        const pricePct = x.targetValue / config.sizing.leverage;
        if (!(pricePct > 0) || pricePct >= 100) {
          errors.push("Objetivo en % del margen: el movimiento de precio resultante debe ser menor que 100 %.");
        }
      }
    }
  }
  if (e.kind === "rsi" && x.exitOnSignal) {
    if (!inRange(x.rsiExitLevel, 50, 95)) {
      errors.push("Nivel de salida del RSI: entre 50 y 95.");
    }
  }
  if (!isInt(x.maxBars) || !inRange(x.maxBars, 0, 2000)) {
    errors.push("Máximo de velas: entero entre 0 (sin límite) y 2000.");
  }

  const s = config.sizing;
  if (s.mode === "risk") {
    if (!(Number.isFinite(s.riskPct) && s.riskPct > 0 && s.riskPct <= LAB_LIMITS.maxRiskPct)) {
      errors.push(`Riesgo por operación: mayor que 0 y hasta ${LAB_LIMITS.maxRiskPct} %.`);
    }
  } else {
    if (!(Number.isFinite(s.capitalPct) && s.capitalPct > 0 && s.capitalPct <= 100)) {
      errors.push("Margen por operación: mayor que 0 y hasta el 100 % del capital.");
    }
    if (!isInt(s.leverage) || !inRange(s.leverage, 1, LAB_LIMITS.maxMarginLeverage)) {
      errors.push(`Apalancamiento: entero entre 1 y ${LAB_LIMITS.maxMarginLeverage}.`);
    }
  }

  const ex = config.execution;
  if (
    !Number.isFinite(ex.initialCapital) ||
    ex.initialCapital < LAB_LIMITS.minCapital ||
    ex.initialCapital > LAB_LIMITS.maxCapital
  ) {
    errors.push(`Capital inicial: entre ${LAB_LIMITS.minCapital} y ${LAB_LIMITS.maxCapital} $.`);
  }
  if (!(Number.isFinite(ex.maxDrawdownPercent) && ex.maxDrawdownPercent > 0 && ex.maxDrawdownPercent <= 100)) {
    errors.push("Caída máxima: entre 0 y 100 % (sin incluir 0).");
  }
  for (const [key, label] of [
    ["commissionBps", "Comisión"],
    ["halfSpreadBps", "Spread"],
    ["slippageBps", "Deslizamiento"],
  ] as const) {
    if (!(Number.isFinite(ex[key]) && ex[key] >= 0)) {
      errors.push(`${label}: no puede ser negativo.`);
    }
  }
  if (ex.commissionBps + ex.halfSpreadBps + ex.slippageBps <= 0) {
    errors.push("Los costes deben ser mayores que cero: el Laboratorio no simula ejecución sin fricción.");
  }
  return errors;
}

/** Cifras que la UI muestra en vivo: margen, posición, riesgo y objetivo en dólares. */
export function localStrategyMoneySummary(config: LocalStrategyConfig): LocalStrategyMoneySummary {
  const capital =
    Number.isFinite(config.execution.initialCapital) && config.execution.initialCapital > 0
      ? config.execution.initialCapital
      : 0;
  const stopPct =
    Number.isFinite(config.exit.stopPct) && config.exit.stopPct > 0 ? config.exit.stopPct : 0;
  const pricePct = localTargetPricePct(config);
  const sizing = config.sizing;
  let margin: number | null = null;
  let leverage: number | null = null;
  let notional: number | null = null;
  let riskAmount = 0;

  if (sizing.mode === "margin") {
    const capitalPct =
      Number.isFinite(sizing.capitalPct) && sizing.capitalPct > 0 ? sizing.capitalPct : 0;
    const lev = Number.isFinite(sizing.leverage) && sizing.leverage > 0 ? sizing.leverage : 0;
    margin = (capital * capitalPct) / 100;
    leverage = lev;
    notional = margin * lev;
    const rawRisk = (notional * stopPct) / 100;
    // La liquidación limita la pérdida máxima a la garantía aportada.
    riskAmount = Math.min(margin, rawRisk);
  } else {
    const riskPct = Number.isFinite(sizing.riskPct) && sizing.riskPct > 0 ? sizing.riskPct : 0;
    if (stopPct > 0) {
      const rawNotional = (capital * riskPct) / stopPct;
      // En modo riesgo (spot sin apalancamiento), la posición no supera el capital.
      notional = Number.isFinite(rawNotional) ? Math.min(capital, rawNotional) : null;
    } else {
      notional = null;
    }
    riskAmount = notional !== null ? (notional * stopPct) / 100 : 0;
  }

  const riskPct = capital > 0 && Number.isFinite(riskAmount) ? (riskAmount / capital) * 100 : 0;
  const targetAmount =
    pricePct !== null && notional !== null && Number.isFinite(notional)
      ? (notional * pricePct) / 100
      : null;
  const targetMarginPct =
    targetAmount !== null && margin !== null && margin > 0 ? (targetAmount / margin) * 100 : null;
  return {
    capital,
    margin,
    notional,
    leverage,
    riskAmount,
    riskPct,
    targetPricePct: pricePct,
    targetAmount,
    targetMarginPct,
    rewardRisk: targetAmount !== null && riskAmount > 0 ? targetAmount / riskAmount : null,
  };
}

function literal(value: number): string {
  if (!Number.isFinite(value)) return "0.0";
  return Number.isInteger(value) ? `${value}.0` : String(value);
}

function integerLiteral(value: number): string {
  return String(Math.round(value));
}

/** Reglas en español de la estrategia (para la ficha y la Consola de Decisiones). */
export function localStrategyRules(config: LocalStrategyConfig): LabTemplate["rules"] {
  const e = config.entry;
  const x = config.exit;
  const both = config.side === "both";
  const rsiModeText: Record<LocalRsiMode, string> = {
    below: "toca sobreventa",
    cross_up: "cruza al alza",
    cross_down: "cruza a la baja",
  };
  let entry: string;
  if (e.kind === "rsi") {
    const long =
      e.rsiMode === "below"
        ? `RSI(${e.rsiPeriod}) ≤ ${e.rsiLevel} (toca sobreventa)`
        : `RSI(${e.rsiPeriod}) ${rsiModeText[e.rsiMode]} ${e.rsiLevel}`;
    const short = both
      ? e.rsiMode === "below"
        ? `; corto si RSI(${e.rsiPeriod}) ≥ ${e.rsiShortLevel}`
        : e.rsiMode === "cross_up"
          ? `; corto si RSI(${e.rsiPeriod}) cruza a la baja ${e.rsiShortLevel}`
          : `; corto si RSI(${e.rsiPeriod}) cruza al alza ${e.rsiShortLevel}`
      : "";
    entry = `${long}${short}`;
  } else {
    const ma = e.maKind === "ema" ? "EMA" : "SMA";
    entry = `${ma}(${e.maFast}) cruza al alza ${ma}(${e.maSlow})${both ? `; corto si cruza a la baja` : ""}`;
  }
  if (e.trend !== "none") {
    const trendMa = e.trend === "ema" ? "EMA" : "SMA";
    entry += `${both ? " (largo con precio sobre" : " (precio sobre"} ${trendMa}(${e.trendPeriod})${both ? ", corto bajo ella)" : ")"}`;
  }
  const exits: string[] = [];
  if (x.targetEnabled) {
    const pricePct = localTargetPricePct(config);
    if (x.targetMode === "margin") {
      exits.push(`objetivo ${pricePct !== null ? formatPlain(pricePct) : "?"} % de precio (${formatPlain(x.targetValue)} % sobre el margen)`);
    } else {
      exits.push(`objetivo ${formatPlain(x.targetValue)} % de precio`);
    }
  }
  if (x.exitOnSignal) {
    if (e.kind === "rsi") {
      exits.push(`RSI cruza ${x.rsiExitLevel}${both ? " (largo) / " + formatPlain(100 - x.rsiExitLevel) + " (corto)" : ""}`);
    } else {
      exits.push("cruce contrario de medias");
    }
  }
  if (x.maxBars > 0) exits.push(`máximo ${x.maxBars} velas`);
  if (exits.length === 0) exits.push("sin salida por señal ni objetivo: solo stop de seguridad");
  return {
    entry,
    exit: exits.join("; "),
    stop: `Stop de seguridad ${formatPlain(x.stopPct)} % desde la entrada`,
  };
}

function formatPlain(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

/** Genera el código wrun-ts de la estrategia (sin `param`: la edición vive en la configuración). */
export function buildLocalStrategySource(config: LocalStrategyConfig): string {
  const e = config.entry;
  const x = config.exit;
  const both = config.side === "both";
  const targetPct = localTargetPricePct(config);
  const header = [
    "//@lang=wrun-ts",
    `// ${config.name.trim().replace(/\s+/g, " ")}`,
    ...(config.description.trim() ? [`// ${config.description.trim().replace(/\s+/g, " ")}`] : []),
    "// Generada por el creador de estrategias local del Laboratorio.",
  ].join("\n");

  if (e.kind === "rsi") {
    const needCruceLong = e.rsiMode !== "below";
    const needCruceShort = both && e.rsiMode !== "below";
    const needExitLong = x.exitOnSignal;
    const needExitShort = both && x.exitOnSignal;
    const lines: string[] = [header];
    lines.push(`output("rsi", line, lower, { color: "#F472B6", width: 1, description: "RSI(${integerLiteral(e.rsiPeriod)})" });`);
    if (e.trend !== "none") {
      const trendLabel = e.trend === "ema" ? "EMA" : "SMA";
      lines.push(`output("tendencia", line, overlay, { color: "#F59E0B", width: 1.5, description: "${trendLabel}(${integerLiteral(e.trendPeriod)})" });`);
    }
    lines.push(`let rsi = new Rsi(${integerLiteral(e.rsiPeriod)});`);
    if (e.trend !== "none") {
      const trendClass = e.trend === "ema" ? "Ema" : "Sma";
      lines.push(`let tendencia = new ${trendClass}(${integerLiteral(e.trendPeriod)});`);
    }
    if (needCruceLong) lines.push("let cruceLong = new Cross();");
    if (needCruceShort) lines.push("let cruceShort = new Cross();");
    if (needExitLong) lines.push("let salidaLong = new Cross();");
    if (needExitShort) lines.push("let salidaShort = new Cross();");
    lines.push("let velasEnPosicion: i32 = 0;");
    lines.push("");
    lines.push("function onStart(): void {");
    lines.push(`  rsi = new Rsi(${integerLiteral(e.rsiPeriod)});`);
    if (e.trend !== "none") {
      const trendClass = e.trend === "ema" ? "Ema" : "Sma";
      lines.push(`  tendencia = new ${trendClass}(${integerLiteral(e.trendPeriod)});`);
    }
    if (needCruceLong) lines.push("  cruceLong = new Cross();");
    if (needCruceShort) lines.push("  cruceShort = new Cross();");
    if (needExitLong) lines.push("  salidaLong = new Cross();");
    if (needExitShort) lines.push("  salidaShort = new Cross();");
    lines.push("  velasEnPosicion = 0;");
    lines.push("}");
    lines.push("");
    lines.push("function onBar(): void {");
    lines.push("  const cierre = bar.close();");
    lines.push("  const valor = rsi.update(cierre);");
    if (e.trend !== "none") {
      lines.push("  const tendenciaActual = tendencia.update(cierre);");
      lines.push("  if (!isNaN(tendenciaActual)) out_tendencia(tendenciaActual);");
    }
    lines.push("  if (isNaN(valor)) return;");
    lines.push("  out_rsi(valor);");
    if (e.trend !== "none") {
      lines.push("  if (isNaN(tendenciaActual)) return;");
    }
    if (needCruceLong) {
      const op = e.rsiMode === "cross_up" ? "== 1" : "== -1";
      lines.push(`  const cruceLargo = cruceLong.update(valor, ${literal(e.rsiLevel)}) ${op};`);
    }
    if (needCruceShort) {
      const op = e.rsiMode === "cross_up" ? "== -1" : "== 1";
      lines.push(`  const cruceCorto = cruceShort.update(valor, ${literal(e.rsiShortLevel)}) ${op};`);
    }
    if (needExitLong) {
      lines.push(`  const saleLargo = salidaLong.update(valor, ${literal(x.rsiExitLevel)}) == 1;`);
    }
    if (needExitShort) {
      lines.push(`  const saleCorto = salidaShort.update(valor, ${literal(100 - x.rsiExitLevel)}) == -1;`);
    }
    const longSignal =
      e.rsiMode === "below"
        ? `valor <= ${literal(e.rsiLevel)}`
        : "cruceLargo";
    const shortSignal =
      e.rsiMode === "below"
        ? `valor >= ${literal(e.rsiShortLevel)}`
        : "cruceCorto";
    const trendLong = e.trend !== "none" ? " && cierre > tendenciaActual" : "";
    const trendShort = e.trend !== "none" ? " && cierre < tendenciaActual" : "";
    lines.push("  const tamano = strategy.positionSize();");
    lines.push("  if (tamano == 0.0) {");
    lines.push("    velasEnPosicion = 0;");
    lines.push(`    if (${longSignal}${trendLong}) {`);
    lines.push('      strategy.long("Entrada").send();');
    if (both) {
      lines.push(`    } else if (${shortSignal}${trendShort}) {`);
      lines.push('      strategy.short("Entrada").send();');
    }
    lines.push("    }");
    lines.push("    return;");
    lines.push("  }");
    lines.push("  velasEnPosicion += 1;");
    const exitConds: string[] = [];
    if (x.exitOnSignal) {
      exitConds.push(both ? "(tamano > 0.0 && saleLargo) || (tamano < 0.0 && saleCorto)" : "saleLargo");
    }
    if (x.maxBars > 0) exitConds.push(`velasEnPosicion >= ${integerLiteral(x.maxBars)}`);
    if (exitConds.length > 0) {
      lines.push(`  if (${exitConds.join(" || ")}) {`);
      lines.push("    strategy.closeAll();");
      lines.push("    velasEnPosicion = 0;");
      lines.push("    return;");
      lines.push("  }");
    }
    if (x.targetEnabled && targetPct !== null) {
      const up = literal(1 + targetPct / 100);
      const down = literal(1 - targetPct / 100);
      lines.push("  const entrada = strategy.positionAvgPrice();");
      lines.push(
        both
          ? `  const objetivo = tamano > 0.0 ? entrada * ${up} : entrada * ${down};`
          : `  const objetivo = entrada * ${up};`,
      );
      lines.push('  strategy.exit("Objetivo").from("Entrada").limit(objetivo).send();');
    }
    lines.push("}");
    lines.push("");
    return lines.join("\n");
  }

  // Cruce de medias (EMA o SMA).
  const maClass = e.maKind === "ema" ? "Ema" : "Sma";
  const maLabel = e.maKind === "ema" ? "EMA" : "SMA";
  const lines: string[] = [header];
  lines.push(`output("rapida", line, overlay, { color: "#22D3EE", width: 2, description: "${maLabel}(${integerLiteral(e.maFast)})" });`);
  lines.push(`output("lenta", line, overlay, { color: "#F472B6", width: 2, description: "${maLabel}(${integerLiteral(e.maSlow)})" });`);
  if (e.trend !== "none") {
    const trendLabel = e.trend === "ema" ? "EMA" : "SMA";
    lines.push(`output("tendencia", line, overlay, { color: "#F59E0B", width: 1.5, description: "${trendLabel}(${integerLiteral(e.trendPeriod)})" });`);
  }
  lines.push(`let rapida = new ${maClass}(${integerLiteral(e.maFast)});`);
  lines.push(`let lenta = new ${maClass}(${integerLiteral(e.maSlow)});`);
  lines.push("let cruce = new Cross();");
  if (e.trend !== "none") {
    const trendClass = e.trend === "ema" ? "Ema" : "Sma";
    lines.push(`let tendencia = new ${trendClass}(${integerLiteral(e.trendPeriod)});`);
  }
  lines.push("let velasEnPosicion: i32 = 0;");
  lines.push("");
  lines.push("function onStart(): void {");
  lines.push(`  rapida = new ${maClass}(${integerLiteral(e.maFast)});`);
  lines.push(`  lenta = new ${maClass}(${integerLiteral(e.maSlow)});`);
  lines.push("  cruce = new Cross();");
  if (e.trend !== "none") {
    const trendClass = e.trend === "ema" ? "Ema" : "Sma";
    lines.push(`  tendencia = new ${trendClass}(${integerLiteral(e.trendPeriod)});`);
  }
  lines.push("  velasEnPosicion = 0;");
  lines.push("}");
  lines.push("");
  lines.push("function onBar(): void {");
  lines.push("  const cierre = bar.close();");
  lines.push("  const valorRapida = rapida.update(cierre);");
  lines.push("  const valorLenta = lenta.update(cierre);");
  if (e.trend !== "none") {
    lines.push("  const tendenciaActual = tendencia.update(cierre);");
    lines.push("  if (!isNaN(tendenciaActual)) out_tendencia(tendenciaActual);");
  }
  lines.push("  if (isNaN(valorRapida) || isNaN(valorLenta)) return;");
  lines.push("  out_rapida(valorRapida);");
  lines.push("  out_lenta(valorLenta);");
  if (e.trend !== "none") {
    lines.push("  if (isNaN(tendenciaActual)) return;");
  }
  lines.push("  const cruceValor = cruce.update(valorRapida, valorLenta);");
  const trendLong = e.trend !== "none" ? " && cierre > tendenciaActual" : "";
  const trendShort = e.trend !== "none" ? " && cierre < tendenciaActual" : "";
  lines.push("  const tamano = strategy.positionSize();");
  lines.push("  if (tamano == 0.0) {");
  lines.push("    velasEnPosicion = 0;");
  lines.push(`    if (cruceValor == 1${trendLong}) {`);
  lines.push('      strategy.long("Entrada").send();');
  if (both) {
    lines.push(`    } else if (cruceValor == -1${trendShort}) {`);
    lines.push('      strategy.short("Entrada").send();');
  }
  lines.push("    }");
  lines.push("    return;");
  lines.push("  }");
  lines.push("  velasEnPosicion += 1;");
  const exitConds: string[] = [];
  if (x.exitOnSignal) {
    exitConds.push(both ? "(tamano > 0.0 && cruceValor == -1) || (tamano < 0.0 && cruceValor == 1)" : "cruceValor == -1");
  }
  if (x.maxBars > 0) exitConds.push(`velasEnPosicion >= ${integerLiteral(x.maxBars)}`);
  if (exitConds.length > 0) {
    lines.push(`  if (${exitConds.join(" || ")}) {`);
    lines.push("    strategy.closeAll();");
    lines.push("    velasEnPosicion = 0;");
    lines.push("    return;");
    lines.push("  }");
  }
  if (x.targetEnabled && targetPct !== null) {
    const up = literal(1 + targetPct / 100);
    const down = literal(1 - targetPct / 100);
    lines.push("  const entrada = strategy.positionAvgPrice();");
    lines.push(
      both
        ? `  const objetivo = tamano > 0.0 ? entrada * ${up} : entrada * ${down};`
        : `  const objetivo = entrada * ${up};`,
    );
    lines.push('  strategy.exit("Objetivo").from("Entrada").limit(objetivo).send();');
  }
  lines.push("}");
  lines.push("");
  return lines.join("\n");
}

/** Convierte la configuración en la ejecución que consume el motor. */
export function executionFromLocalConfig(config: LocalStrategyConfig): LabExecution {
  const sizing: LabSizing =
    config.sizing.mode === "margin"
      ? {
          type: "margin",
          capitalPct: config.sizing.capitalPct,
          leverage: config.sizing.leverage,
        }
      : { type: "risk", riskPct: config.sizing.riskPct };
  return {
    initialCapital: config.execution.initialCapital,
    commissionBps: config.execution.commissionBps,
    halfSpreadBps: config.execution.halfSpreadBps,
    slippageBps: config.execution.slippageBps,
    sizing,
    safetyStop: { mode: "pct", value: config.exit.stopPct },
    maxDrawdownPercent: config.execution.maxDrawdownPercent,
    fillTiming: "next_open",
    allowedSide: config.side === "both" ? "both" : "long",
  };
}

/** Plantilla ejecutable (con `params: []`) a partir de una estrategia local guardada. */
export function templateFromLocalConfig(args: {
  id: string;
  name: string;
  config: LocalStrategyConfig;
}): LabTemplate {
  const { config } = args;
  const execution = executionFromLocalConfig(config);
  const templateExecution: LabTemplateExecution = {
    initialCapital: execution.initialCapital,
    riskPct: config.sizing.mode === "risk" ? config.sizing.riskPct : 0,
    ...(config.sizing.mode === "margin"
      ? {
          marginSizing: {
            capitalPct: config.sizing.capitalPct,
            leverage: config.sizing.leverage,
          },
        }
      : {}),
    safetyStop: { ...execution.safetyStop },
    maxDrawdownPercent: execution.maxDrawdownPercent,
    allowedSide: execution.allowedSide,
    commissionBps: execution.commissionBps,
    halfSpreadBps: execution.halfSpreadBps,
    slippageBps: execution.slippageBps,
  };
  return {
    id: args.id,
    name: args.name,
    version: LOCAL_STRATEGY_VERSION,
    description:
      config.description.trim() || "Estrategia local creada en el Laboratorio.",
    family: "personalizada",
    hypothesisId: "LOCAL",
    source: buildLocalStrategySource(config),
    execution: templateExecution,
    params: [],
    rules: localStrategyRules(config),
  };
}

/** Frase corta del tamaño para la ficha y la telemetría. */
export function formatLocalSizing(config: LocalStrategyConfig): string {
  if (config.sizing.mode === "margin") {
    return `Margen ${formatPlain(config.sizing.capitalPct)} % × ${config.sizing.leverage} (posición ${formatPlain(config.sizing.capitalPct * config.sizing.leverage)} % del capital)`;
  }
  return `Riesgo ${formatPlain(config.sizing.riskPct)} % por operación`;
}
