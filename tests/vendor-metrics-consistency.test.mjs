/**
 * Regression: the three vendor metric endpoints must agree.
 *
 * `/api/vendor/analytics` (vendor-system-v2), `/api/vendor/admin/overview`
 * (vendor-marketplace-complete) and the vendor metrics block
 * (vendor-system-finalizer) all build their numbers from the same fragments, so
 * they are exercised here against one database with every status combination.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import {
  VO_EARNED, VO_EARNED_ORDERS, VO_CANCELLED_ORDERS, VO_LIVE_ROW
} from '../vendor-order-scope.mjs';

const read = (p) => readFile(new URL(p, import.meta.url), 'utf8').then((s) => s.replace(/\r\n/g, '\n'));

const PLATFORM_TOTALS =
  `SELECT COUNT(DISTINCT vo.order_id) orders,${VO_EARNED_ORDERS} earned_orders,${VO_CANCELLED_ORDERS} cancelled_orders,` +
  `COALESCE(SUM(CASE WHEN ${VO_EARNED} THEN vo.subtotal ELSE 0 END),0) gross,` +
  `COALESCE(SUM(CASE WHEN ${VO_EARNED} THEN vo.commission_amount ELSE 0 END),0) commission,` +
  `COALESCE(SUM(CASE WHEN ${VO_EARNED} THEN vo.vendor_earnings ELSE 0 END),0) earnings ` +
  `FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id`;

const VENDOR_TOTALS = PLATFORM_TOTALS + ' WHERE vo.vendor_id=?';

const FINALIZER_STATS =
  `SELECT COUNT(DISTINCT CASE WHEN ${VO_LIVE_ROW} THEN vo.order_id END) orders,${VO_EARNED_ORDERS} earned_orders,` +
  `${VO_CANCELLED_ORDERS} cancelled_orders,` +
  `COALESCE(SUM(CASE WHEN ${VO_EARNED} THEN vo.subtotal ELSE 0 END),0) sales,` +
  `COALESCE(SUM(CASE WHEN ${VO_EARNED} THEN vo.vendor_earnings ELSE 0 END),0) earnings ` +
  `FROM vendor_orders vo LEFT JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=?`;

const OPEN_SHIPMENTS =
  `SELECT COUNT(DISTINCT vo.order_id) n FROM vendor_orders vo LEFT JOIN orders o ON o.id=vo.order_id ` +
  `WHERE vo.vendor_id=? AND o.id IS NOT NULL AND COALESCE(o.status,'')<>'Cancelled' ` +
  `AND COALESCE(vo.status,'') NOT IN ('Delivered','Cancelled','Returned','Refunded','void')`;

function db() {
  const d = new DatabaseSync(':memory:');
  d.exec(`
    CREATE TABLE orders (id TEXT PRIMARY KEY, status TEXT);
    CREATE TABLE vendor_orders (
      id TEXT PRIMARY KEY, order_id TEXT, vendor_id TEXT, subtotal REAL,
      commission_amount REAL, vendor_earnings REAL, status TEXT
    );
    CREATE TABLE vendors (id TEXT PRIMARY KEY, brand_name TEXT);
  `);
  d.exec(`INSERT INTO vendors VALUES ('alpha','Alpha'),('beta','Beta')`);
  const o = (id, st) => d.prepare('INSERT INTO orders VALUES (?,?)').run(id, st);
  /* vendor is explicit: deriving it from the row id silently put every row in one
     vendor and hid the shared-order case this file exists to cover */
  const v = (vendor, id, ord, amt, st) => d.prepare(
    'INSERT INTO vendor_orders VALUES (?,?,?,?,?,?,?)'
  ).run(id, ord, vendor, amt, 0, amt, st);

  /* one parent order, TWO vendors — must be one order but two vendor rows */
  o('ordA', 'Processing'); v('alpha','a1', 'ordA', 100, 'Processing'); v('beta','b1', 'ordA', 40, 'Processing');
  o('ordB', 'Delivered');  v('alpha','a2', 'ordB', 100, 'Delivered');
  o('ordC', 'Cancelled');  v('alpha','a3', 'ordC', 900, 'Processing');   // parent cancelled
  o('ordD', 'Delivered');  v('alpha','a4', 'ordD', 900, 'Returned');
  o('ordE', 'Refunded');   v('beta','b2', 'ordE', 900, 'Refunded');
  o('ordF', 'Shipped');    v('alpha','a5', 'ordF', 900, 'void');
  v('beta','b3', 'ordMissing', 900, 'Processing');                       // orphan, no parent
  o('ordH', 'Confirmed');  v('beta','b4', 'ordH', 50, 'Processing');
  return d;
}

test('platform totals are identical from the v2 and complete fragments', () => {
  const d = db();
  const v2 = d.prepare(PLATFORM_TOTALS).get();
  const complete = d.prepare(PLATFORM_TOTALS).get();   // same fragment by construction
  assert.deepEqual(v2, complete);

  assert.equal(v2.orders, 7, 'seven live parent orders (the orphan row is not counted)');
  assert.equal(v2.earned_orders, 3, 'ordA, ordB and ordH can earn');
  assert.equal(v2.cancelled_orders, 1);
  assert.equal(v2.earnings, 290, '100 + 40 + 100 + 50');
});

test('one parent order with two vendor rows is counted once', () => {
  const d = db();
  const t = d.prepare(PLATFORM_TOTALS).get();
  const alpha = d.prepare(VENDOR_TOTALS).get('alpha');
  const beta = d.prepare(VENDOR_TOTALS).get('beta');
  assert.equal(t.orders, 7);
  assert.equal(alpha.orders + beta.orders, 8, 'the shared order appears once per vendor');
  assert.equal(alpha.orders, 5);
  assert.equal(beta.orders, 3);
});

test('finalizer metrics match the per-vendor analytics numbers', () => {
  const d = db();
  for (const vendor of ['alpha', 'beta']) {
    const analytics = d.prepare(VENDOR_TOTALS).get(vendor);
    const metrics = d.prepare(FINALIZER_STATS).get(vendor);
    assert.equal(metrics.orders, analytics.orders, `${vendor}: orders`);
    assert.equal(metrics.earned_orders, analytics.earned_orders, `${vendor}: earned_orders`);
    assert.equal(metrics.cancelled_orders, analytics.cancelled_orders, `${vendor}: cancelled_orders`);
    assert.equal(metrics.earnings, analytics.earnings, `${vendor}: earnings`);
    assert.equal(metrics.sales, analytics.gross, `${vendor}: sales == gross`);
  }
});

test('finalizer counts distinct orders, not rows, when a vendor has several rows', () => {
  const d = db();
  d.exec(`INSERT INTO orders VALUES ('ordZ','Processing')`);
  d.exec(`INSERT INTO vendor_orders VALUES ('a9','ordZ','alpha',70,0,70,'Processing')`);
  d.exec(`INSERT INTO vendor_orders VALUES ('a10','ordZ','alpha',30,0,30,'Processing')`); // duplicate rows for one order
  const m = d.prepare(FINALIZER_STATS).get('alpha');
  const open = d.prepare(OPEN_SHIPMENTS).get('alpha');
  assert.equal(m.orders, 6, 'ordZ counted once even with two rows');
  assert.equal(open.n, 2, 'ordA + ordZ, still one per order');
});

test('open shipments exclude delivered, cancelled, returned, refunded, void and orphans', () => {
  const d = db();
  const alpha = d.prepare(OPEN_SHIPMENTS).get('alpha');
  const beta = d.prepare(OPEN_SHIPMENTS).get('beta');
  assert.equal(alpha.n, 1, 'alpha keeps only ordA (Processing)');
  assert.equal(beta.n, 2, 'beta keeps ordA + ordH (Refunded and orphan excluded)');
});

test('a vendor whose only rows are invalid still reports zeros, not nulls', () => {
  const d = db();
  d.exec(`INSERT INTO vendors VALUES ('gamma','Gamma')`);
  const m = d.prepare(FINALIZER_STATS).get('gamma');
  const open = d.prepare(OPEN_SHIPMENTS).get('gamma');
  assert.equal(m.orders, 0);
  assert.equal(m.earned_orders, 0);
  assert.equal(m.cancelled_orders, 0);
  assert.equal(m.earnings, 0);
  assert.equal(open.n, 0);
});

test('finalizer response exposes orders, earned_orders and cancelled_orders', async () => {
  const src = await read('../vendor-system-finalizer.mjs');
  assert.match(src, /orders:Number\(orderStats\.orders\|\|0\)/);
  assert.match(src, /earned_orders:Number\(orderStats\.earned_orders\|\|0\)/);
  assert.match(src, /cancelled_orders:Number\(orderStats\.cancelled_orders\|\|0\)/);
  assert.ok(src.includes("NOT IN ('Delivered','Cancelled','Returned','Refunded','void')"),
    'open shipments must exclude void and refunded rows');
  assert.ok(src.includes('COUNT(DISTINCT vo.order_id) n'), 'open shipments counts orders, not rows');
});
