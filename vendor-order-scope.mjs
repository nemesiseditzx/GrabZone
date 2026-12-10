/*!
 * Canonical scope for vendor money.
 *
 * A vendor order counts as EARNED revenue only when neither the vendor row nor
 * its parent order is in a terminal/invalid state. Order counts stay separate:
 * history (including cancellations) must remain visible, but cancelled rows can
 * never add money to revenue, commission, balances or payouts.
 *
 * Aliases must be `vo` (vendor_orders) and `o` (orders) — every query that uses
 * these fragments joins orders as `o`.
 */

/** True when the row may contribute money. */
export const VO_EARNED =
  /* a split whose parent order no longer exists can never pay out (this is what
     the LEFT JOIN in the payout query would otherwise let through) */
  "o.id IS NOT NULL" +
  " AND COALESCE(vo.status,'') NOT IN ('void','Cancelled','Returned','Refunded')" +
  " AND COALESCE(o.status,'') <> 'Cancelled'";

/** COALESCE(SUM(<expr>),0) restricted to earned rows. */
export const voEarnedSum = (expr) =>
  "COALESCE(SUM(CASE WHEN " + VO_EARNED + " THEN " + expr + " ELSE 0 END),0)";

/** Number of distinct orders that were cancelled (history, not revenue). */
export const VO_CANCELLED_ORDERS =
  "COUNT(DISTINCT CASE WHEN COALESCE(o.status,'') = 'Cancelled' THEN vo.order_id END)";

/** Number of distinct orders that may still earn money. */
export const VO_EARNED_ORDERS =
  "COUNT(DISTINCT CASE WHEN " + VO_EARNED + " THEN vo.order_id END)";

/** Rows that represent a real, existing parent order (drops orphaned splits). */
export const VO_LIVE_ROW = "o.id IS NOT NULL";
