/**
 * Sales history aggregation module.
 *
 * CURRENT LIMITATION: The Telegram resale API (payments.GetResaleStarGifts)
 * returns only currently listed (active) gifts. The schema does not track
 * completed sales — listings transition to "inactive" when they disappear,
 * but we cannot distinguish "sold" vs "delisted" vs "transferred".
 *
 * Future: track disappearance patterns, or use a Telegram API for
 * completed trades if one becomes available.
 */

export type SalesHistoryResult = {
  available: false;
  reason: string;
};

export async function getSalesHistory(
  _giftId: string,
): Promise<SalesHistoryResult> {
  return {
    available: false,
    reason:
      "No completed sales data source. The listings table tracks active/inactive " +
      "state but cannot distinguish sold vs. delisted.",
  };
}
