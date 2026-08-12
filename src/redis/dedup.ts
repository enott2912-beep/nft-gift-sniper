import { env } from "../config/env.js";
import { redis } from "./client.js";

export async function claimListing(slug: string, priceStars: number): Promise<boolean> {
  const key = `listing:${slug}:${priceStars}`;
  const result = await redis.set(key, "1", "EX", env.DEDUP_TTL_SECONDS, "NX");
  return result === "OK";
}
