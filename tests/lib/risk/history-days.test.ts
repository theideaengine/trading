import { describe, it, expect } from "vitest";
import { lastBarPerDate } from "@/lib/services/risk/data";

describe("lastBarPerDate", () => {
  it("keeps one bar per day and takes the later one", () => {
    const bars = [
      { date: "2031-03-02", close: 10 },
      { date: "2031-03-03", close: 11 },
      { date: "2031-03-03", close: 11.4 },
    ];
    expect(lastBarPerDate(bars)).toEqual([
      { date: "2031-03-02", close: 10 },
      { date: "2031-03-03", close: 11.4 },
    ]);
  });

  it("leaves a history without repeats as it is", () => {
    const bars = [{ date: "2031-03-02" }, { date: "2031-03-03" }];
    expect(lastBarPerDate(bars)).toEqual(bars);
  });
});
