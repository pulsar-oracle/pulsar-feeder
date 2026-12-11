import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { BinanceAdapter } from "./binance";
import { CoinGeckoAdapter } from "./coingecko";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Replace fetch with one that returns `body` and records the requested URL. */
function stubFetch(body: unknown, status = 200): { urls: string[] } {
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { urls };
}

test("BinanceAdapter scales the ticker price and requests the right symbol", async () => {
  const { urls } = stubFetch({ price: "0.123456" });
  assert.equal(await new BinanceAdapter("XLM_USD").fetchValue(), 123_456n);
  assert.match(urls[0], /symbol=XLMUSDT$/);
});

test("BinanceAdapter rejects an unmapped feed without calling the API", async () => {
  const { urls } = stubFetch({ price: "1" });
  await assert.rejects(new BinanceAdapter("DOGE_USD").fetchValue(), /No Binance symbol mapping/);
  assert.equal(urls.length, 0);
});

test("BinanceAdapter rejects a non-numeric price", async () => {
  stubFetch({ price: "n/a" });
  await assert.rejects(new BinanceAdapter("BTC_USD").fetchValue(), /Invalid price from Binance/);
});

test("CoinGeckoAdapter scales the price and requests the right coin id", async () => {
  const { urls } = stubFetch({ bitcoin: { usd: 64000.5 } });
  assert.equal(await new CoinGeckoAdapter("BTC_USD").fetchValue(), 64_000_500_000n);
  assert.match(urls[0], /ids=bitcoin&vs_currencies=usd$/);
});

test("CoinGeckoAdapter rejects a response missing the coin", async () => {
  stubFetch({});
  await assert.rejects(new CoinGeckoAdapter("ETH_USD").fetchValue(), /No price returned for ethereum/);
});

test("CoinGeckoAdapter rejects an unmapped feed and an HTTP error", async () => {
  await assert.rejects(new CoinGeckoAdapter("DOGE_USD").fetchValue(), /No CoinGecko mapping/);
  stubFetch({}, 429);
  await assert.rejects(new CoinGeckoAdapter("XLM_USD").fetchValue(), /CoinGecko request failed: 429/);
});
