-- GrabZone data repair (additive only: no history is deleted, no balance is changed)
-- 1) Accounts that predate customer_wallet_registry never got a wallet row.
INSERT INTO customer_wallet_registry(clerk_user_id, wallet_id, rewards_phone, status, created_at, updated_at)
SELECT ca.clerk_user_id,
       'GZW-' || upper(substr(hex(randomblob(6)), 1, 12)),
       ca.rewards_phone,
       'linked',
       datetime('now'),
       datetime('now')
FROM customer_accounts ca
WHERE ca.rewards_phone IS NOT NULL
  AND ca.rewards_phone <> ''
  AND NOT EXISTS (
        SELECT 1 FROM customer_wallet_registry r WHERE r.clerk_user_id = ca.clerk_user_id
      );

-- 2) One wallet's balance disagreed with its ledger. Record the difference so the
--    ledger is the single source of truth; the balance itself is left untouched.
INSERT INTO grabpoints_ledger(
  id, phone, order_id, points, type, created_at, reference, reason, admin_id, balance_after, qualifying_points
)
SELECT 'RECON-' || lower(substr(hex(randomblob(8)), 1, 16)),
       p.phone,
       NULL,
       p.points - COALESCE((SELECT SUM(l.points) FROM grabpoints_ledger l WHERE l.phone = p.phone), 0),
       'reconcile',
       datetime('now'),
       'ledger-drift-repair',
       'Wallet balance did not match the transaction ledger; the difference is recorded here so the ledger is authoritative.',
       NULL,
       p.points,
       0
FROM customer_points p
WHERE p.points <> COALESCE((SELECT SUM(l.points) FROM grabpoints_ledger l WHERE l.phone = p.phone), 0);
