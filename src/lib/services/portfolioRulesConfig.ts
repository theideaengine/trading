/* Your own thresholds for the rule checklist — server only (node:fs).
 *
 * Optional: if PORTFOLIO_RULES_FILE names a JSON file inside the container,
 * its values replace the defaults. Any key may be omitted; no file or an
 * invalid file → the generic defaults.
 */

import { readFile } from "node:fs/promises";
import { z } from "zod";
import { DEFAULT_THRESHOLDS, type RuleThresholds } from "./portfolioRules";
import { logger } from "../logger";

const pctField = z.number().finite().min(0).max(1000);

export const thresholdsFileSchema = z
  .object({
    maxPositionPct: pctField,
    maxTop3Pct: pctField,
    maxForeignCurrencyPct: pctField,
    minCashPct: pctField,
    maxFeePct: pctField,
  })
  .partial();

/** Merge a parsed file over the defaults (pure — exported for tests). */
export function mergeThresholds(raw: unknown): {
  thresholds: RuleThresholds;
  source: "custom" | "generic";
} {
  const parsed = thresholdsFileSchema.safeParse(raw);
  if (!parsed.success) return { thresholds: { ...DEFAULT_THRESHOLDS }, source: "generic" };
  return { thresholds: { ...DEFAULT_THRESHOLDS, ...parsed.data }, source: "custom" };
}

export async function loadRuleThresholds(): Promise<{
  thresholds: RuleThresholds;
  source: "custom" | "generic";
}> {
  const file = process.env.PORTFOLIO_RULES_FILE;
  if (!file) return { thresholds: { ...DEFAULT_THRESHOLDS }, source: "generic" };
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return { thresholds: { ...DEFAULT_THRESHOLDS }, source: "generic" };
  }
  try {
    const merged = mergeThresholds(JSON.parse(text));
    if (merged.source === "generic")
      logger.warn("Portfolio rules file failed validation — using generic thresholds");
    return merged;
  } catch {
    logger.warn("Portfolio rules file is not valid JSON — using generic thresholds");
    return { thresholds: { ...DEFAULT_THRESHOLDS }, source: "generic" };
  }
}
