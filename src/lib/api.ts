import { invoke } from "@tauri-apps/api/core";
import { demoCall } from "@/lib/demo";
import type {
  AccountStatus,
  AccountUser,
  AuthOutcome,
  LinkPollOutcome,
  LinkStart,
  SyncRow,
} from "@/lib/accounts";
import type { AssetCategory, ExchangeId } from "@/lib/catalog";
import type { OrderBookResponse } from "@/lib/orderBook";
import type { UpdateInstallOutcome, UpdateStatus } from "@/lib/update";
import type {
  AppInfo,
  AppStateData,
  CalendarEvent,
  ChartResponse,
  ExportResult,
  Financials,
  FredPoint,
  Fundamentals,
  MarketMovers,
  MarketNewsItem,
  NewsItem,
  OptionsSnapshot,
  Quote,
  SaveInfo,
  ScreenerRow,
  SearchResult,
  SparkSeries,
  WebhookInput,
  WebhookResult,
} from "@/lib/types";

type BackendMode = "unknown" | "tauri" | "demo";
let backendMode: BackendMode = "unknown";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Detecta si el puente IPC pertenece a Wattatrading (comando `app_info` propio)
 * y no a otra app Tauri que hospede la página (p. ej. una vista previa).
 */
async function resolveBackend(): Promise<"tauri" | "demo"> {
  if (backendMode !== "unknown") return backendMode;
  if (isTauri()) {
    try {
      const info = await invoke<AppInfo>("app_info");
      backendMode = info.backend === "rust" ? "tauri" : "demo";
      return backendMode;
    } catch {
      backendMode = "demo";
      return "demo";
    }
  }
  backendMode = "demo";
  return "demo";
}

/** true solo si el puente IPC pertenece a Wattatrading (no a otra app Tauri que hospede la página). */
export async function hasNativeBackend(): Promise<boolean> {
  return (await resolveBackend()) === "tauri";
}

async function call<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const mode = await resolveBackend();
  if (mode === "tauri") return invoke<T>(command, args);
  return demoCall<T>(command, args);
}

/** Capa de datos tipada: comandos Rust (Tauri) o proveedor demo (navegador). */
export const api = {
  fetchChart(
    symbol: string,
    range: string,
    interval: string,
    prepost = false,
  ): Promise<ChartResponse> {
    return call<ChartResponse>("fetch_chart", {
      symbol,
      range,
      interval,
      prepost,
    });
  },
  fetchQuotes(symbols: string[]): Promise<Quote[]> {
    return call<Quote[]>("fetch_quotes", { symbols });
  },
  fetchSparks(
    symbols: string[],
    range = "1d",
    interval = "15m",
  ): Promise<SparkSeries[]> {
    return call<SparkSeries[]>("fetch_sparks", { symbols, range, interval });
  },
  searchSymbols(
    query: string,
    category: AssetCategory = "todas",
    exchange: ExchangeId = "todos",
  ): Promise<SearchResult[]> {
    return call<SearchResult[]>("search_symbols", {
      query,
      category,
      exchange,
    });
  },
  fetchFred(id: string): Promise<FredPoint[]> {
    return call<FredPoint[]>("fetch_fred", { id });
  },
  fetchOrderBook(symbol: string, levels = 14): Promise<OrderBookResponse> {
    return call<OrderBookResponse>("fetch_order_book", { symbol, levels });
  },
  loadState(): Promise<AppStateData | null> {
    return call<AppStateData | null>("load_state");
  },
  saveState(state: AppStateData): Promise<SaveInfo> {
    return call<SaveInfo>("save_state", { stateJson: state });
  },
  appInfo(): Promise<AppInfo> {
    return call<AppInfo>("app_info");
  },
  fetchFundamentals(symbol: string): Promise<Fundamentals> {
    return call<Fundamentals>("fetch_fundamentals", { symbol });
  },
  fetchFinancials(symbol: string): Promise<Financials> {
    return call<Financials>("fetch_financials", { symbol });
  },
  fetchNews(symbols: string[]): Promise<NewsItem[]> {
    return call<NewsItem[]>("fetch_news", { symbols });
  },
  fetchMarketNews(force = false): Promise<MarketNewsItem[]> {
    return call<MarketNewsItem[]>("fetch_market_news", { force });
  },
  fetchCalendar(symbols: string[]): Promise<CalendarEvent[]> {
    return call<CalendarEvent[]>("fetch_calendar", { symbols });
  },
  fetchOptions(symbol: string, expiration?: number | null): Promise<OptionsSnapshot> {
    return call<OptionsSnapshot>("fetch_options", {
      symbol,
      expiration: expiration ?? null,
    });
  },
  fetchScreener(symbols: string[]): Promise<ScreenerRow[]> {
    return call<ScreenerRow[]>("fetch_screener", { symbols });
  },
  fetchMarketMovers(): Promise<MarketMovers> {
    return call<MarketMovers>("fetch_market_movers");
  },
  sendWebhook(input: WebhookInput): Promise<WebhookResult> {
    return call<WebhookResult>("send_webhook", { ...input });
  },
  saveExport(fileName: string, content: string): Promise<ExportResult> {
    return call<ExportResult>("save_export", { fileName, content });
  },
  accountStatus(): Promise<AccountStatus> {
    return call<AccountStatus>("account_status");
  },
  accountSignUp(email: string, password: string, username: string): Promise<AuthOutcome> {
    return call<AuthOutcome>("account_sign_up", { email, password, username });
  },
  accountSignIn(email: string, password: string): Promise<AccountUser> {
    return call<AccountUser>("account_sign_in", { email, password });
  },
  accountRequestPasswordReset(email: string): Promise<null> {
    return call<null>("account_request_password_reset", { email });
  },
  accountResetPassword(
    email: string,
    code: string,
    newPassword: string,
  ): Promise<AccountUser> {
    return call<AccountUser>("account_reset_password", { email, code, newPassword });
  },
  accountChangePassword(newPassword: string): Promise<null> {
    return call<null>("account_change_password", { newPassword });
  },
  accountSignOut(): Promise<null> {
    return call<null>("account_sign_out");
  },
  accountDeleteCloudData(): Promise<null> {
    return call<null>("account_delete_cloud_data");
  },
  accountLinkStart(): Promise<LinkStart> {
    return call<LinkStart>("account_link_start");
  },
  accountLinkPoll(code: string): Promise<LinkPollOutcome> {
    return call<LinkPollOutcome>("account_link_poll", { code });
  },
  accountLinkApprove(code: string): Promise<null> {
    return call<null>("account_link_approve", { code });
  },
  syncPull(): Promise<SyncRow[]> {
    return call<SyncRow[]>("sync_pull");
  },
  syncPush(rows: SyncRow[]): Promise<null> {
    return call<null>("sync_push", { rows });
  },
  updateCheck(): Promise<UpdateStatus> {
    return call<UpdateStatus>("update_check");
  },
  updateInstall(): Promise<UpdateInstallOutcome> {
    return call<UpdateInstallOutcome>("update_install");
  },
};
