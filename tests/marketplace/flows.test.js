import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mysql from "mysql2/promise";

const marketplaceOrigin = "http://localhost:3000";
const staffOrigin = "http://localhost:3002";
const postal = "600001";
const tokenHash = (token) => createHash("sha256").update(token).digest("hex");

test("shared checkout, seller fulfillment, driver tracking, and support against isolated MySQL", {
  skip: process.env.RUN_MYSQL_FLOW_TESTS !== "1", timeout: 60_000,
}, async (t) => {
  dotenv.config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });
  const source = process.env.DB_NAME;
  assert.ok(source && /^[a-zA-Z0-9_]+$/.test(source));
  const database = `np_flow_${randomBytes(8).toString("hex")}`;
  const schema = await mysql.createConnection({ host: process.env.DB_HOST || "localhost", port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, timezone: "Z" });
  await schema.query("CREATE DATABASE ??", [database]);
  let server;
  let pool;
  t.after(async () => {
    try {
      if (server) await new Promise((resolve) => server.close(resolve));
      if (pool) await pool.end();
      await schema.query("DROP DATABASE ??", [database]);
    } finally { await schema.end(); }
  });
  await schema.query("USE ??", [database]);
  for (const table of ["users", "seller_profiles", "categories", "products", "product_images", "orders", "order_items",
    "user_addresses", "cart_items", "auth_sessions", "staff_accounts", "staff_roles", "staff_permissions", "staff_role_permissions",
    "staff_sessions", "admin_audit_logs"]) {
    await schema.query("CREATE TABLE ?? LIKE ??", [table, `${source}.${table}`]);
  }
  const migrations = new URL("../../database/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter((name) => Number(name.slice(0, 3)) >= 10).sort()) {
    const sql = await readFile(new URL(file, migrations), "utf8");
    for (const statement of sql.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) await schema.query(statement);
  }

  Object.assign(process.env, { DB_NAME: database, NODE_ENV: "test", FRONTEND_URL: marketplaceOrigin,
    ADMIN_FRONTEND_ORIGIN: staffOrigin, MANUAL_DELIVERY_PINCODES: postal, MANUAL_DELIVERY_FEE_PAISE: "1250",
    OPENAI_API_KEY: "fixture-key", OPENAI_SUPPORT_MODEL: "fixture-model", CARRIER_WEBHOOK_TOKEN: "fixture-webhook-token",
    SHIPROCKET_EMAIL: "carrier@example.test", SHIPROCKET_PASSWORD: "fixture-password" });
  const nativeFetch = globalThis.fetch;
  const providerPaths = [];
  let aiRequests = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { hostname, pathname } = new URL(url);
    const body = options?.body ? JSON.parse(options.body) : null;
    if (hostname === "api.openai.com") {
      aiRequests++;
      assert.equal(body.store, false);
      const output = body.input.find(({ type }) => type === "function_call_output");
      if (!output) return Response.json({ status: "completed", output: [{ type: "function_call", name: "search_help_articles",
        call_id: "fixture-call", arguments: JSON.stringify({ query: "delivery", language: "en" }) }] });
      assert.match(output.output, /track-your-order/);
      assert.doesNotMatch(output.output, /Test Recipient|Example Road/);
      if (!body.stream) return Response.json({ status: "completed", output: [] });
      return new Response('data: {"type":"response.output_text.delta","delta":"Track the shipment from My orders."}\n\n' +
        'data: {"type":"response.completed","response":{"usage":{"input_tokens":8,"output_tokens":6}}}\n\n');
    }
    if (hostname === "apiv2.shiprocket.in") {
      providerPaths.push(pathname);
      if (pathname.endsWith("/auth/login")) return Response.json({ token: "fixture-carrier-bearer" });
      assert.equal(options.headers.Authorization, "Bearer fixture-carrier-bearer");
      if (pathname.endsWith("/serviceability/")) return Response.json({ data: { available_courier_companies: [{ courier_company_id: 17,
        courier_name: "Fixture carrier", rate: 43, etd: "Tomorrow" }] } });
      if (pathname.endsWith("/orders/create/adhoc")) {
        assert.equal(body.payment_method, "COD");
        assert.equal(body.billing_pincode, Number(postal));
        assert.equal(body.shipping_charges, "12.50");
        return Response.json({ order_id: 451, shipment_id: 452 });
      }
      if (pathname.endsWith("/assign/awb")) {
        assert.equal(body.shipment_id, 452);
        return Response.json({ response: { data: { awb_code: "TEST900", courier_name: "Fixture carrier" } } });
      }
      if (pathname.endsWith("/generate/pickup")) return Response.json({ pickup_status: 1 });
      throw new Error(`Unexpected carrier call ${pathname}`);
    }
    return nativeFetch(url, options);
  });
  const { default: app } = await import("../../src/app.js");
  ({ default: pool } = await import("../../src/config/db.js"));
  const { generateAccessToken } = await import("../../src/utils/tokens.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function user(name, role = "customer") {
    const [row] = await pool.execute("INSERT INTO users (name, email, password, role, terms_accepted_at) VALUES (?, ?, 'test', ?, UTC_TIMESTAMP())",
      [name, `${name}@example.test`, role]);
    const id = row.insertId;
    const sid = randomUUID();
    await pool.execute(`INSERT INTO auth_sessions (id, user_id, refresh_token_hash, expires_at)
      VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL 1 HOUR)`, [sid, id, tokenHash(sid)]);
    return { id, cookie: `access_token=${generateAccessToken(id, sid)}`, origin: marketplaceOrigin };
  }
  const buyer = await user("buyer");
  const other = await user("other");
  const driver = await user("driver");
  const nextDriver = await user("next-driver");
  const firstSeller = await user("first-seller", "seller");
  const secondSeller = await user("second-seller", "seller");
  const [category] = await pool.execute("INSERT INTO categories (name, slug, status) VALUES ('Desks', 'desks', 'active')");

  async function product(seller, title, quantity) {
    let [[profile]] = await pool.execute("SELECT id FROM seller_profiles WHERE user_id = ?", [seller.id]);
    if (!profile) {
      const [created] = await pool.execute(`INSERT INTO seller_profiles (user_id, seller_type, shop_name, verification_status, seller_status)
        VALUES (?, 'individual', ?, 'verified', 'active')`, [seller.id, title]);
      profile = { id: created.insertId };
    }
    const [row] = await pool.execute(`INSERT INTO products (seller_id, category_id, name, description, price, product_condition, stock, status, location, city)
      VALUES (?, ?, ?, 'Fixture description', '50.00', 'good', ?, 'available', 'Fixture area', 'Chennai')`, [profile.id, category.insertId, title, quantity]);
    return row.insertId;
  }
  const first = await product(firstSeller, "Desk", 1);
  const second = await product(secondSeller, "Chair", 3);
  const [role] = await pool.execute("INSERT INTO staff_roles (role_key, name) VALUES ('super_admin', 'Superadmin')");
  const [account] = await pool.execute(`INSERT INTO staff_accounts (staff_code, name, email, password_hash, role_id, status, mfa_enabled)
    VALUES ('FIXTURE', 'Staff member', 'staff@example.test', 'test', ?, 'active', 1)`, [role.insertId]);
  const token = randomBytes(32).toString("hex");
  await pool.execute(`INSERT INTO staff_sessions (id, staff_id, token_hash, mfa_verified_at, last_activity_at, expires_at)
    VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 1 HOUR)`, [randomUUID(), account.insertId, tokenHash(token)]);
  const staff = { cookie: `admin_session=${token}`, origin: staffOrigin };

  async function call(actor, path, { method = "GET", body, headers = {}, status = 200 } = {}) {
    const response = await fetch(base + "/api" + path, { method, headers: {
      ...(actor && { Cookie: actor.cookie, Origin: actor.origin }),
      ...(actor?.origin === staffOrigin && { "X-Admin-Request": "1" }),
      ...(body !== undefined && { "Content-Type": "application/json" }), ...headers,
    }, body: body === undefined ? undefined : JSON.stringify(body) });
    const raw = await response.text();
    assert.ok([status].flat().includes(response.status), `${method} ${path}: expected ${status}, got ${response.status} ${raw}`);
    return { status: response.status, data: response.headers.get("content-type")?.includes("application/json") ? JSON.parse(raw) : raw };
  }
  const post = (actor, path, body, status = 200) => call(actor, path, { method: "POST", body, status });
  const address = (await post(buyer, "/addresses", { full_name: "Test Recipient", phone: "9876543210", address_line: "5 Example Road",
    city: "Chennai", state: "Tamil Nadu", pincode: postal }, 201)).data.address;
  const line = (product_id) => ({ product_id, quantity: 1 });
  await call(buyer, "/cart", { method: "PUT", body: { items: [line(first), line(second)] } });
  await call(other, "/cart", { method: "PUT", body: { items: [line(first)] } });
  const home = (await post(buyer, "/checkout/quotes", { deliveryType: "home_delivery", addressId: address.id, items: [line(first), line(second)] }, 201)).data.quote;
  assert.equal(home.totalPaise, "12500");
  const pickup = (await post(other, "/checkout/quotes", { deliveryType: "local_pickup", items: [line(first)] }, 201)).data.quote;
  const checkout = (actor, quote, key, status) => call(actor, "/checkout/orders", { method: "POST", body: { quoteId: quote.id }, headers: { "Idempotency-Key": key }, status });
  const mainKey = randomUUID();
  const retry = await Promise.all([checkout(buyer, home, mainKey, [200, 201]), checkout(buyer, home, mainKey, [200, 201])]);
  assert.deepEqual(retry.map(({ status }) => status).sort(), [200, 201]);
  assert.equal(retry[0].data.orderId, retry[1].data.orderId);
  const orderId = retry[0].data.orderId;
  await checkout(other, pickup, randomUUID(), 409);
  assert.equal((await call(buyer, `/checkout/attempts/${mainKey}`)).data.orderId, orderId);
  await call(other, `/checkout/attempts/${mainKey}`, { status: 404 });
  await call(other, `/orders/${orderId}`, { status: 404 });
  assert.equal((await call(buyer, "/orders")).data.orders.length, 1);
  const purchase = (await call(buyer, `/orders/${orderId}`)).data.order;
  assert.equal(purchase.orders.length, 2);
  const [order, remaining] = purchase.orders;
  await call(secondSeller, `/seller/orders/${order.id}`, { status: 404 });
  for (const action of ["confirm", "pack", "ready", "shipments"]) await post(firstSeller, `/seller/orders/${order.id}/${action}`);
  const shipment = order.shipment_id;
  for (const agent of [driver, nextDriver]) await call(staff, `/admin/delivery-agents/${agent.id}`, { method: "PUT", body: { active: true } });
  const assignment = (await post(staff, `/admin/shipments/${shipment}/assignments`, { driverId: driver.id })).data.assignmentId;
  await post(driver, `/driver/assignments/${assignment}/accept`);
  const sessionId = (await post(driver, `/driver/assignments/${assignment}/tracking`, undefined, 201)).data.sessionId;
  const point = { sessionId, sequence: 1, latitude: 13.08, longitude: 80.27, accuracy: 9, capturedAt: new Date().toISOString() };
  await post(driver, `/driver/assignments/${assignment}/location`, point);
  assert.equal((await post(driver, `/driver/assignments/${assignment}/location`, point)).data.accepted, false);
  assert.equal(Number((await call(buyer, `/shipments/${shipment}/location`)).data.location.latitude), 13.08);
  await call(other, `/shipments/${shipment}/location`, { status: 404 });
  const reassigned = (await post(staff, `/admin/shipments/${shipment}/assignments`, { driverId: nextDriver.id })).data.assignmentId;
  assert.equal((await call(buyer, `/shipments/${shipment}/location`)).data.location, null);
  await post(driver, `/driver/assignments/${assignment}/location`, point, 409);
  await post(nextDriver, `/driver/assignments/${reassigned}/accept`);
  await post(nextDriver, `/driver/assignments/${reassigned}/start`);
  await post(nextDriver, `/driver/assignments/${reassigned}/exception`, { reason: "Recipient asked for a later attempt" });
  assert.equal((await call(staff, "/admin/shipments?status=exception")).data.shipments[0].id, shipment);
  await post(nextDriver, `/driver/assignments/${reassigned}/start`);
  await post(nextDriver, `/driver/assignments/${reassigned}/cod-collections`, { amountPaise: "6250" });
  await post(nextDriver, `/driver/assignments/${reassigned}/complete`, { recipientName: "Test Recipient" });
  await post(buyer, `/orders/${orderId}/cancellation-requests`, { sellerOrderId: remaining.id, reason: "Fixture cancellation" });
  await post(buyer, `/orders/${orderId}/cancellation-requests`, { sellerOrderId: remaining.id, reason: "Idempotent retry" });
  const [[stock]] = await pool.execute("SELECT stock FROM products WHERE id = ?", [second]);
  assert.equal(stock.stock, 3);
  const tracking = (await call(buyer, `/orders/${orderId}/tracking`)).data.shipments;
  assert.deepEqual(tracking.map(({ status }) => status), ["delivered", "cancelled"]);

  const finalProduct = await product(firstSeller, "Last unit", 1);
  const competing = await Promise.all([buyer, other].map(async (user) => {
    await call(user, "/cart", { method: "PUT", body: { items: [line(finalProduct)] } });
    return (await post(user, "/checkout/quotes", { deliveryType: "local_pickup", items: [line(finalProduct)] }, 201)).data.quote;
  }));
  const race = await Promise.all([buyer, other].map((user, index) => checkout(user, competing[index], randomUUID(), [201, 409])));
  assert.deepEqual(race.map(({ status }) => status).sort(), [201, 409]);

  await call(buyer, "/cart", { method: "PUT", body: { items: [line(second)] } });
  const courierQuote = (await post(buyer, "/checkout/quotes", { deliveryType: "home_delivery", addressId: address.id, items: [line(second)] }, 201)).data.quote;
  const courierOrder = (await checkout(buyer, courierQuote, randomUUID(), 201)).data.orderId;
  const [courierLine] = (await call(buyer, `/orders/${courierOrder}`)).data.order.orders;
  for (const action of ["confirm", "pack", "ready", "shipments"]) await post(secondSeller, `/seller/orders/${courierLine.id}/${action}`);
  const courierShipment = `/admin/shipments/${courierLine.shipment_id}`;
  const rates = (await call(staff, `${courierShipment}/carrier-rates?pickupPincode=${postal}&weight=1`)).data.options;
  assert.equal(rates[0].id, 17);
  await post(staff, `${courierShipment}/carrier-actions/book`, { pickupLocation: "Fixture pickup", weight: 1, length: 10, breadth: 10, height: 10, courierId: 17 }, 202);
  const { processCarrierJobs } = await import("../../src/modules/delivery/carrier-jobs.js");
  const { processCarrierReceipts } = await import("../../src/modules/delivery/carrier-webhook.js");
  await processCarrierJobs();
  assert.equal((await call(staff, courierShipment)).data.shipment.tracking_number, "TEST900");
  await post(staff, `${courierShipment}/carrier-actions/pickup`, {}, 202);
  await processCarrierJobs();
  assert.ok(providerPaths.some((url) => url.endsWith("/generate/pickup")));
  const sendWebhook = (current_status, date, token = "fixture-webhook-token", status = 200) => call(null, "/webhooks/carrier-updates", {
    method: "POST", headers: { "x-api-key": token }, status,
    body: { awb: "TEST900", current_status, current_timestamp: date.toISOString() },
  });
  const now = new Date();
  await sendWebhook("Delivered", now, "wrong-token", 401);
  await sendWebhook("Delivered", now);
  await sendWebhook("Delivered", now);
  await processCarrierReceipts();
  await sendWebhook("In Transit", new Date(now.getTime() - 60_000));
  await processCarrierReceipts();
  const carrierTracking = (await call(buyer, `/orders/${courierOrder}/tracking`)).data.shipments[0];
  assert.equal(carrierTracking.status, "delivered");
  assert.equal(carrierTracking.events.filter(({ status }) => status === "delivered").length, 1);

  const conversationId = (await post(buyer, "/support/conversations", undefined, 201)).data.conversationId;
  const aiReply = await post(buyer, `/support/conversations/${conversationId}/messages/stream`, { message: "How do I track my delivery?" });
  assert.match(aiReply.data, /Track the shipment from My orders/);
  assert.equal(aiRequests, 3);
  const ticketId = (await post(buyer, "/support/tickets", { conversationId, subject: "Fixture support", summary: "Please help with my order", orderId: order.id }, 201)).data.ticketId;
  await call(other, `/support/tickets/${ticketId}`, { status: 404 });
  await call(staff, `/admin/support/tickets/${ticketId}`, { method: "PATCH", body: { status: "in_progress" } });
  await post(staff, `/admin/support/tickets/${ticketId}/replies`, { message: "Test response" }, 201);
  await post(buyer, `/support/conversations/${conversationId}/messages/stream`, { message: "Thanks" });
  assert.equal(aiRequests, 3, "the assistant pauses after handoff");
  const ticket = (await call(buyer, `/support/tickets/${ticketId}`)).data.ticket;
  assert.equal(ticket.messages.at(-2).body, "Test response");
  assert.equal(ticket.mode, "human");

  const { startOperations } = await import("../../src/workers/operations.worker.js");
  const emitted = [];
  const reachingBuyer = Promise.withResolvers();
  const stop = startOperations({ to: (room) => ({ emit(event, data) {
    emitted.push({ room, event, data });
    if (room === `user:${buyer.id}` && event === "support.message.created") reachingBuyer.resolve();
  } }) }, false);
  try {
    await Promise.race([reachingBuyer.promise, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error("Realtime outbox did not publish")), 5000);
      timer.unref();
      reachingBuyer.promise.then(() => clearTimeout(timer));
    })]);
  } finally { await stop(); }
  const location = emitted.filter(({ event }) => event === "shipment.location.updated");
  assert.deepEqual(location, [{ room: `user:${buyer.id}`, event: "shipment.location.updated", data: { id: String(shipment) } }]);
});
