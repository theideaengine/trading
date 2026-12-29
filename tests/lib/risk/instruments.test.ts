import { describe, it, expect } from "vitest";
import {
  REGISTRY,
  canonicalTicker,
  instrumentFor,
  proxyForLine,
  proxyForSleeve,
  sleeveForTheme,
} from "@/lib/services/risk/instruments";
import { parseEcbCsv } from "@/lib/services/risk/data";

describe("instrument registry", () => {
  it("prices a listed ticker under its own symbol", () => {
    expect(instrumentFor("AAPL").priceSymbol).toBe("AAPL");
    expect(instrumentFor("SPY").kind).toBe("fund");
    expect(instrumentFor("SPY").lookthrough).toBe(true);
  });
  it("maps CFD labels to Yahoo symbols", () => {
    expect(canonicalTicker("USA 500 (SPX)")).toBe("^GSPC");
    expect(canonicalTicker("usa tech 100")).toBe("^NDX");
    expect(canonicalTicker("aapl")).toBe("AAPL");
  });
  it("infers a kind for unknown tickers without claiming facts", () => {
    const x = instrumentFor("ZZZ");
    expect(x.known).toBe(false);
    expect(x.kind).toBe("equity");
    expect(x.underlying).toEqual({ USD: 1 });
    expect(instrumentFor("ZZZ.L").underlying).toEqual({ OTHER: 1 });
    expect(instrumentFor("^FOO").kind).toBe("index");
    expect(instrumentFor("DOGE-USD").kind).toBe("crypto");
  });
  it("holds no ticker of a private book", () => {
    expect(Object.keys(REGISTRY).length).toBeLessThan(40);
    for (const [key, inst] of Object.entries(REGISTRY)) {
      expect(inst.theme.length, key).toBeGreaterThan(0);
      expect(Object.values(inst.underlying).reduce((a, b) => a + b, 0), key).toBeCloseTo(1, 10);
    }
  });
});

describe("proxies", () => {
  it("maps sleeves to the research proxies", () => {
    expect(proxyForSleeve("Large companies")).toBe("SPX");
    expect(proxyForSleeve("Index funds")).toBe("MSCIW");
    expect(proxyForSleeve("Gold & commodities")).toBe("GOLD");
    expect(proxyForSleeve("Crypto")).toBe("BTC");
    expect(proxyForSleeve("Bonds & cash")).toBe("BASE_FLAT");
  });
  it("uses USD cash for the bond fund and EUR flat for cash lines", () => {
    expect(proxyForLine("BND", "Bonds & cash")).toBe("USD_CASH");
    expect(proxyForLine(null, "Large companies")).toBe("BASE_FLAT");
  });
  it("puts holdings in a sleeve by theme", () => {
    expect(sleeveForTheme(instrumentFor("MSFT").theme)).toBe("Large companies");
    expect(sleeveForTheme(instrumentFor("^GSPC").theme)).toBe("Index funds");
    expect(sleeveForTheme("Other")).toBe("Other");
  });
});

describe("parseEcbCsv", () => {
  it("reads TIME_PERIOD / OBS_VALUE and sorts", () => {
    const csv = [
      "KEY,FREQ,CURRENCY,TIME_PERIOD,OBS_VALUE,OBS_STATUS",
      'EXR.D.USD.EUR.SP00.A,D,USD,2029-01-03,1.0919,A',
      '"EXR.D.USD.EUR.SP00.A",D,USD,2029-01-02,1.0956,A',
      "EXR.D.USD.EUR.SP00.A,D,USD,2029-01-04,,M",
    ].join("\n");
    expect(parseEcbCsv(csv)).toEqual({ dates: ["2029-01-02", "2029-01-03"], values: [1.0956, 1.0919] });
  });
  it("returns empty for an unexpected header", () => {
    expect(parseEcbCsv("a,b\n1,2")).toEqual({ dates: [], values: [] });
  });
});
