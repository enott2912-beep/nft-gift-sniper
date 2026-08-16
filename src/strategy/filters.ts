import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { rules, type Rule } from "../db/schema/index.js";
import type { Listing } from "../db/schema/index.js";

export async function findMatchingRules(listing: Listing): Promise<Rule[]> {
  const allEnabled = await db
    .select()
    .from(rules)
    .where(eq(rules.enabled, true));

  return allEnabled
    .filter((rule) => {
      if (rule.giftId && rule.giftId !== listing.giftId) return false;
      if (rule.modelName && rule.modelName !== listing.modelName) return false;
      if (rule.backdropName && rule.backdropName !== listing.backdropName) return false;
      if (rule.patternName && rule.patternName !== listing.patternName) return false;
      return true;
    })
    .sort((a, b) => {
      const specificity = (r: Rule) =>
        [r.modelName, r.backdropName, r.patternName].filter(Boolean).length;
      return specificity(b) - specificity(a);
    });
}
