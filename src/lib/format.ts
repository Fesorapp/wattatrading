const DASH = "—";

export function priceDigits(symbol: string, price: number): number {
  if (symbol.endsWith("=X")) {
    if (price < 2) return 4;
    if (price < 10) return 3;
    return 2;
  }
  if (symbol === "^TNX") return 3;
  if (price >= 1) return 2;
  if (price >= 0.01) return 4;
  return 6;
}

/** Precio con el prefijo/sufijo que corresponde al tipo de activo. */
export function formatQuotePrice(
  symbol: string,
  price: number | null | undefined,
): string {
  if (price == null || !Number.isFinite(price)) return DASH;
  const digits = priceDigits(symbol, price);
  const body = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(price);
  if (symbol === "^TNX") return `${body}%`;
  if (symbol.startsWith("^") || symbol.endsWith("=X")) return body;
  // Pares de exchanges cripto: la moneda de cotización varía (USDT, USDC, EUR…).
  if (symbol.includes(":")) return body;
  return `$${body}`;
}

export function formatMoney(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const abs = Math.abs(value);
  const body = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(abs);
  return `${value < 0 ? "-" : ""}$${body}`;
}

export function formatSignedMoney(
  value: number | null | undefined,
  digits = 2,
): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const body = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(abs);
  return `${sign}$${body}`;
}

/** Cambio con signo; en pares de exchanges cripto va sin "$" porque la moneda varía. */
export function formatSignedQuoteChange(
  symbol: string,
  value: number | null | undefined,
  digits = 2,
): string {
  if (!symbol.includes(":")) return formatSignedMoney(value, digits);
  if (value == null || !Number.isFinite(value)) return DASH;
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  const body = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(value));
  return `${sign}${body}`;
}

export function formatSignedPercent(
  value: number | null | undefined,
  digits = 2,
): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${Math.abs(value).toFixed(digits)}%`;
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return `${value.toFixed(digits)}%`;
}

export function formatCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const abs = Math.abs(value);
  const units: Array<[number, string]> = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [factor, suffix] of units) {
    if (abs >= factor) {
      const scaled = value / factor;
      return `${scaled.toFixed(Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2)}${suffix}`;
    }
  }
  return value.toFixed(0);
}

export function formatQuantity(value: number): string {
  if (!Number.isFinite(value)) return DASH;
  if (Math.abs(value) >= 1000) {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
  }
  return Number(value.toFixed(6)).toString();
}

export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString("es-ES", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString("es-ES", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDayMonth(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
  });
}

export function toneClass(value: number | null | undefined): string {
  if (value == null || value === 0) return "text-muted";
  return value > 0 ? "text-up" : "text-down";
}
