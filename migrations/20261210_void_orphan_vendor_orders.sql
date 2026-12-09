-- GrabZone repair: stale vendor sub-orders left behind by deleted orders.
-- These rows point at orders that no longer exist, yet they still carry
-- vendor_earnings, so vendor dashboards count money that was never earned.
-- Nothing is deleted: the rows are marked void so the history stays auditable.
UPDATE vendor_orders
SET status = 'void',
    vendor_earnings = 0,
    commission_amount = 0,
    admin_note = COALESCE(admin_note, '') || ' [auto] voided: parent order no longer exists'
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = vendor_orders.order_id)
  AND COALESCE(status, '') <> 'void';
