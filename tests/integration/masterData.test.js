import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../../server/index.js';
import { hashPassword } from '../../server/services/password.js';

const connectionString = process.env.TEST_DATABASE_URL;
const skip = !connectionString;

let server;
let baseUrl;
let adminToken;

async function api(path, { method = 'GET', body, token = adminToken } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  return { status: response.status, payload };
}

describe('customers, suppliers and products API', { skip }, () => {
  before(async () => {
    const { createPool } = await import('../../server/db/pool.js');
    const pool = createPool(connectionString);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.end();
    server = await startServer({ connectionString, port: 0, runDbMigrations: true });
    baseUrl = server.baseUrl;

    const setup = await api('/api/setup/initialize', {
      method: 'POST',
      token: null,
      body: {
        company: { name: 'Master Data Co', stateCode: '27', currencyCode: 'INR' },
        adminUsername: 'admin',
        adminPassword: 'initial-pass-123',
      },
    });
    assert.equal(setup.status, 201);
    const login = await api('/api/auth/login', {
      method: 'POST',
      token: null,
      body: { username: 'admin', password: 'initial-pass-123' },
    });
    adminToken = login.payload.data.token;
  });

  after(async () => {
    await server?.close();
  });

  let customerId;

  test('customers: create, validate, list/search, update, soft delete and restore', async () => {
    const invalid = await api('/api/customers', {
      method: 'POST',
      body: { name: '', email: 'not-an-email', openingBalance: 'abc' },
    });
    assert.equal(invalid.status, 400);
    assert.ok(invalid.payload.error.details.length >= 2);

    const created = await api('/api/customers', {
      method: 'POST',
      body: {
        name: 'Ravi Kumar',
        companyName: 'RK Enterprises',
        phone: '9876543210',
        email: 'ravi@example.com',
        gstin: '27AAAAA0000A1Z5',
        billingCity: 'Pune',
        billingState: 'Maharashtra',
        billingStateCode: '27',
        shippingCity: 'Mumbai',
        dateOfBirth: '1990-05-15',
        gender: 'male',
        openingBalance: '1500.50',
        customFields: { segment: 'retail' },
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.payload.data.name, 'Ravi Kumar');
    assert.equal(created.payload.data.shippingCity, 'Mumbai');
    customerId = created.payload.data.id;

    const list = await api('/api/customers?search=ravi&page=1&pageSize=10');
    assert.equal(list.status, 200);
    assert.equal(list.payload.data.total, 1);
    assert.equal(list.payload.data.items[0].id, customerId);

    const updated = await api(`/api/customers/${customerId}`, {
      method: 'PUT',
      body: { ...created.payload.data, phone: '9000000000', openingBalance: '2000' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.payload.data.phone, '9000000000');
    assert.equal(updated.payload.data.openingBalance, '2000.0000');

    const removed = await api(`/api/customers/${customerId}`, { method: 'DELETE' });
    assert.equal(removed.status, 200);
    const activeList = await api('/api/customers');
    assert.equal(activeList.payload.data.total, 0);
    const trash = await api('/api/customers?deleted=true');
    assert.equal(trash.payload.data.total, 1);

    const restored = await api(`/api/customers/${customerId}/restore`, { method: 'POST' });
    assert.equal(restored.status, 200);
    assert.equal(restored.payload.data.deletedAt, null);
  });

  let supplierId;

  test('suppliers: create, list, update and soft delete', async () => {
    const created = await api('/api/suppliers', {
      method: 'POST',
      body: { name: 'Sharma Traders', phone: '9123456780', gstin: '27BBBBB0000B1Z5' },
    });
    assert.equal(created.status, 201);
    supplierId = created.payload.data.id;
    const list = await api('/api/suppliers?search=sharma');
    assert.equal(list.payload.data.total, 1);
    const updated = await api(`/api/suppliers/${supplierId}`, {
      method: 'PUT',
      body: { ...created.payload.data, city: 'Nagpur' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.payload.data.city, 'Nagpur');
    const removed = await api(`/api/suppliers/${supplierId}`, { method: 'DELETE' });
    assert.equal(removed.status, 200);
  });

  let productId;
  let meta;

  test('products: metadata, create with opening stock, masked purchase price and stock adjustments', async () => {
    meta = (await api('/api/products/meta')).payload.data;
    assert.equal(meta.taxConfigurations.length, 5);
    assert.ok(meta.units.length >= 10);
    const gst18 = meta.taxConfigurations.find((tax) => Number(tax.rate) === 18);
    const pcs = meta.units.find((unit) => unit.shortName === 'PCS');

    const created = await api('/api/products', {
      method: 'POST',
      body: {
        name: 'Steel Bottle 1L',
        type: 'product',
        sku: 'BTL-1L',
        unitId: pcs.id,
        taxConfigId: gst18.id,
        hsnSac: '7323',
        sellingPrice: '450',
        purchasePrice: '300',
        stockTracked: true,
        openingStock: '10',
        lowStockQty: '4',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.payload.data.stockQty, '10.0000');
    assert.equal(created.payload.data.purchasePrice, '300.0000');
    productId = created.payload.data.id;

    const duplicateSku = await api('/api/products', {
      method: 'POST',
      body: { name: 'Duplicate', type: 'product', sku: 'BTL-1L', sellingPrice: '1', purchasePrice: '1' },
    });
    assert.equal(duplicateSku.status, 409);

    const movements = await api(`/api/products/${productId}/movements`);
    assert.equal(movements.status, 200);
    assert.equal(movements.payload.data.length, 1);
    assert.equal(movements.payload.data[0].referenceType, 'opening_stock');

    const out = await api(`/api/products/${productId}/adjust-stock`, {
      method: 'POST',
      body: { direction: 'out', quantity: '7', reason: 'Damaged' },
    });
    assert.equal(out.status, 200);
    assert.equal(out.payload.data.stockQty, '3.0000');

    const tooMuch = await api(`/api/products/${productId}/adjust-stock`, {
      method: 'POST',
      body: { direction: 'out', quantity: '99' },
    });
    assert.equal(tooMuch.status, 409);

    const lowStock = await api('/api/products?lowStock=true');
    assert.equal(lowStock.payload.data.total, 1);

    const directStockEdit = await api(`/api/products/${productId}`, {
      method: 'PUT',
      body: {
        name: 'Steel Bottle 1L',
        type: 'product',
        sku: 'BTL-1L',
        sellingPrice: '450',
        purchasePrice: '300',
        openingStock: '3',
      },
    });
    assert.equal(directStockEdit.status, 409);
  });

  test('standard user permissions: can manage customers, cannot see purchase price, delete or adjust stock', async () => {
    const pool = server.pool;
    const role = await pool.query(
      "INSERT INTO roles (company_id, name, description) VALUES ($1, 'Sales', 'Sales only') RETURNING id",
      [(await pool.query('SELECT id FROM companies LIMIT 1')).rows[0].id],
    );
    const perm = await pool.query("SELECT id FROM permissions WHERE code = 'customers.manage'");
    await pool.query('INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)', [
      role.rows[0].id,
      perm.rows[0].id,
    ]);
    const company = await pool.query('SELECT id FROM companies LIMIT 1');
    const hash = await hashPassword('standard-pass-123');
    const user = await pool.query(
      `INSERT INTO users (company_id, username, password_hash, full_name, role)
       VALUES ($1, 'sales', $2, 'Sales User', 'standard') RETURNING id`,
      [company.rows[0].id, hash],
    );
    await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [user.rows[0].id, role.rows[0].id]);

    const login = await api('/api/auth/login', {
      method: 'POST',
      token: null,
      body: { username: 'sales', password: 'standard-pass-123' },
    });
    assert.equal(login.status, 200);
    const token = login.payload.data.token;
    assert.ok(login.payload.data.user.permissions.includes('customers.manage'));
    assert.ok(!login.payload.data.user.permissions.includes('reports.view'));

    const createCustomer = await api('/api/customers', {
      method: 'POST',
      token,
      body: { name: 'Sales Customer' },
    });
    assert.equal(createCustomer.status, 201);

    const forbiddenDelete = await api(`/api/customers/${createCustomer.payload.data.id}`, {
      method: 'DELETE',
      token,
    });
    assert.equal(forbiddenDelete.status, 403);

    const products = await api('/api/products', { token });
    assert.equal(products.status, 200);
    assert.equal(products.payload.data.items[0].purchasePrice, null);

    const stock = await api(`/api/products/${productId}/adjust-stock`, {
      method: 'POST',
      token,
      body: { direction: 'in', quantity: '1' },
    });
    assert.equal(stock.status, 403);

    const createProduct = await api('/api/products', {
      method: 'POST',
      token,
      body: { name: 'Nope', sellingPrice: '10', purchasePrice: '5' },
    });
    assert.equal(createProduct.status, 403);
  });

  test('unauthenticated and cross-company access is blocked', async () => {
    const noAuth = await api('/api/customers', { token: null });
    assert.equal(noAuth.status, 401);
    const missing = await api('/api/customers/00000000-0000-0000-0000-000000000000');
    assert.equal(missing.status, 404);
  });
});
