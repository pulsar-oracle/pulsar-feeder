import type { FeedAdapter } from "./index";
import { fetchJson } from "./http";
import { toScaledPrice } from "./price";

const BINANCE_SYMBOLS: Record<string, string> = {
  XLM_USD: "XLMUSDT",
  BTC_USD: "BTCUSDT",
  ETH_USD: "ETHUSDT",
};

/**
 * Binance spot price feed adapter.
 * Uses the public Binance REST API ticker endpoint.
 */
export class BinanceAdapter implements FeedAdapter {
  constructor(public feedId: string) {}

  async fetchValue(): Promise<bigint> {
    const symbol = BINANCE_SYMBOLS[this.feedId];
    if (!symbol) throw new Error(`No Binance symbol mapping for feed: ${this.feedId}`);

    const url = `https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`;
    const data = await fetchJson<{ price: string }>(url, "Binance");
    return toScaledPrice(parseFloat(data.price), "Binance");
  }
}
