/**
 * Regression: vendor money must ignore cancelled / void / returned / refunded rows.
 *
 * These are the exact aggregate fragments the live endpoints build
 * (vendor-system-v2, vendor-marketplace-complete, vendor-system-finalizer), run
 * against an in-memory SQLite database with one row per status combination.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import {
  VO_EARNED, VO_EARNED_ORDERS, VO_CANCELLED_ORDERS, VO_LIVE_ROW
} from '../vendor-order-scope.mjs';

const read = (p) => readFile(new URL(p, import.meta.url), 'utf8').then((s) => s.replace(/\r\n/g, '\n'));

function freshDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE orders (id TEXT PRIMARY KEY, status TEXT, created_at TEXT);
    CREATE TABLE vendor_orders (
      id TEXT PRIMARY KEY, order_id TEXT, vendor_id TEXT, subtotal REAL,
      commission_amount REAL, vendor_earnings REAL, status TEXT, created_at TEXT
    );
    CREATE TABLE vendor_order_items (
      id TEXT PRIMARY KEY, vendor_order_id TEXT, order_item_id TEXT,
      product_id TEXT, quantity INTEGER, line_total REAL
    );
    CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE vendors (id TEXT PRIMARY KEY, brand_name TEXT);
  `);
  db.exec(`INSERT INTO vendors VALUES ('v1','Valid Vendor')`);

  const order = (id, status) =>
    db.prepare('INSERT INTO orders VALUES (?,?,?)').run(id, status, '2026-10-01T00:00:00Z');
  const vo = (id, orderId, earn, status, created = '2026-10-01T00:00:00Z') =>
    db.prepare(
      'INSERT INTO vendor_orders (id,order_id,vendor_id,subtotal,commission_amount,vendor_earnings,status,created_at) VALUES (?,?,?,?,?,?,?,?)'
    ).run(id, orderId, 'v1', earn, 0, earn, status, created);

  /* 1 */ order('o-valid-delivered', 'Delivered');  vo('vo-1', 'o-valid-delivered', 100, 'Delivered');
  /* 2 */ order('o-valid-processing', 'Processing'); vo('vo-2', 'o-valid-processing', 50, 'Processing');
  /* 3 */ order('o-cancelled-parent', 'Cancelled');  vo('vo-3', 'o-cancelled-parent', 900, 'Processing');
  /* 4 */ order('o-void-row', 'Shipped');             vo('vo-4', 'o-void-row', 900, 'void');
  /* 5 */ order('o-cancelled-row', 'Delivered');      vo('vo-5', 'o-cancelled-row', 900, 'Cancelled');
  /* 6 */ order('o-returned', 'Delivered');           vo('vo-6', 'o-returned', 900, 'Returned');
  /* 7 */ order('o-refunded', 'Refunded');            vo('vo-7', 'o-refunded', 900, 'Refunded');
  /* 8 */ vo('vo-8', 'o-missing-parent', 900, 'Processing');   // orphaned split

  db.exec(`
    INSERT INTO products VALUES ('p1','Widget');
    INSERT INTO vendor_order_items VALUES ('i1','vo-1','oi1','p1',2,100);
    INSERT INTO vendor_order_items VALUES ('i2','vo-3','oi2','p1',5,900);
    INSERT INTO vendor_order_items VALUES ('i3','vo-4','oi3','p1',5,900);
  `);
  return db;
}

const TOTALS_SQL =
  `SELECT COUNT(DISTINCT vo.order_id) orders,${VO_EARNED_ORDERS} earned_orders,${VO_CANCELLED_ORDERS} cancelled_orders,` +
  `COALESCE(SUM(CASE WHEN ${VO_EARNED} THEN vo.subtotal ELSE 0 END),0) gross,` +
  `COALESCE(SUM(CASE WHEN ${VO_EARNED} THEN vo.commission_amount ELSE 0 END),0) commission,` +
  `COALESCE(SUM(CASE WHEN ${VO_EARNED} THEN vo.vendor_earnings ELSE 0 END),0) earnings ` +
  `FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=?`;

test('earned revenue ignores cancelled parents, void, cancelled, returned and refunded rows', () => {
  const db = freshDb();
  const r = db.prepare(TOTALS_SQL).get('v1');
  assert.equal(r.earnings, 150, 'only the delivered + processing rows may earn');
  assert.equal(r.gross, 150);
  assert.equal(r.commission, 0);
});

test('order counts stay separate from revenue and keep cancelled history', () => {
  const db = freshDb();
  const r = db.prepare(TOTALS_SQL).get('v1');
  assert.equal(r.orders, 7, 'every live parent is still counted (orphan excluded)');
  assert.equal(r.earned_orders, 2, 'only rows that can still earn count as earned');
  assert.equal(r.cancelled_orders, 1, 'cancelled parents are reported separately');
});

test('pending and processing orders are not dropped from counts', () => {
  const db = freshDb();
  const r = db.prepare(TOTALS_SQL).get('v1');
  const pending = db.prepare(
    "SELECT COUNT(*) n FROM vendor_orders WHERE vendor_id=? AND status NOT IN ('Delivered','Cancelled','Returned')"
  ).get('v1');
  assert.ok(r.orders >= pending.n, 'open-order count must not exceed the total');
  assert.ok(pending.n > 0, 'processing rows are still visible as open');
});

test('best sellers exclude cancelled and void rows', () => {
  const db = freshDb();
  const sql =
    `SELECT p.name,voi.product_id,` +
    `SUM(CASE WHEN ${VO_EARNED} THEN voi.quantity ELSE 0 END) units,` +
    `SUM(CASE WHEN ${VO_EARNED} THEN voi.line_total ELSE 0 END) revenue ` +
    `FROM vendor_order_items voi LEFT JOIN products p ON p.id=voi.product_id ` +
    `JOIN vendor_orders vo ON vo.id=voi.vendor_order_id JOIN orders o ON o.id=vo.order_id ` +
    `WHERE vo.vendor_id=? GROUP BY voi.product_id,p.name ORDER BY units DESC LIMIT 10`;
  const rows = db.prepare(sql).all('v1');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].units, 2, 'the 5-unit cancelled row and the 5-unit void row must not count');
  assert.equal(rows[0].revenue, 100);
});

test('payout list only sums valid financial records', () => {
  const db = freshDb();
  const sql =
    `SELECT v.id,v.brand_name,` +
    `COALESCE(SUM(CASE WHEN ${VO_EARNED} THEN vo.vendor_earnings ELSE 0 END),0) earnings,` +
    `COUNT(CASE WHEN ${VO_EARNED} THEN vo.id END) orders ` +
    `FROM vendors v LEFT JOIN vendor_orders vo ON vo.vendor_id=v.id ` +
    `LEFT JOIN orders o ON o.id=vo.order_id GROUP BY v.id`;
  const r = db.prepare(sql).get();
  assert.equal(r.earnings, 150);
  assert.equal(r.orders, 2);
});

test('orphaned splits are not counted as orders', () => {
  const db = freshDb();
  const r = db.prepare(`SELECT COUNT(CASE WHEN ${VO_LIVE_ROW} THEN 1 END) n FROM vendor_orders vo LEFT JOIN orders o ON o.id=vo.order_id`).get();
  assert.equal(r.n, 7, '8 rows exist but one has no parent order');
});

test('the live modules build their queries from the shared scope', async () => {
  for (const file of ['../vendor-system-v2.mjs', '../vendor-marketplace-complete.mjs', '../vendor-system-finalizer.mjs']) {
    const src = await read(file);
    assert.ok(src.includes("from './vendor-order-scope.mjs'"), `${file} must import the scope module`);
    assert.ok(src.includes('VO_EARNED'), `${file} must apply the earned predicate`);
  }
});
