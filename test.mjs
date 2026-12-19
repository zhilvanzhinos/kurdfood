import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
const key = randomUUID(),
  phone = "09120000000",
  real = fetch;
Object.assign(process.env, {
  DB_PATH: ":memory:",
  ADMIN_KEY: key,
  PORT: "31877",
  FARAZ_TOKEN: "test",
  FARAZ_FROM: "+983000505",
  FARAZ_PATTERN: "test",
  FARAZ_DELIVERY_PATTERN: "delivery",
  FARAZ_PARAM: "code",
});
let code;
global.fetch = async (url, opt) => {
  assert.equal(url, "https://edge.ippanel.com/v1/api/send");
  code = JSON.parse(opt.body).params.code;
  return Response.json({ meta: { status: true } });
};
const backupFolder = mkdtempSync(tmpdir() + "/backup-test-");
process.env.BACKUP_DIR = backupFolder;
const { server, workingHours } = await import("./server.mjs");
if (!server.listening) await once(server, "listening");
async function post(path, b = {}, status = 200) {
  const r = await real("http://127.0.0.1:31877/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(b),
  });
  assert.equal(r.status, status, path);
  return r.json();
}
try {
  delete process.env.UPDATE_DIR;
  assert.equal((await post("systemUpdate", { key })).state, "disabled");
  const dir = mkdtempSync(tmpdir() + "/saqqez-");
  try {
    mkdirSync(dir + "/queue");
    process.env.UPDATE_DIR = dir;
    await post("systemUpdate", {}, 400);
    await post("updateStatus", { key: "wrong" }, 400);
    assert.equal((await post("updateStatus", { key })).state, "idle");
    for (let i = 0; i < 2; i++)
      assert.equal((await post("systemUpdate", { key })).state, "running");
    writeFileSync(dir + "/status", "success");
    rmSync(dir + "/queue/request", { recursive: true });
    assert.equal((await post("updateStatus", { key })).state, "success");
  } finally {
    delete process.env.UPDATE_DIR;
    rmSync(dir, { recursive: true });
  }
  const base = "http://127.0.0.1:31877";
  const calendar = await (await real(base + "/design/calendar.js")).text();
  const iran = runInNewContext(calendar + "\niran");
  assert.equal(iran.when("2027-03-20T20:35:00Z"), "یکشنبه، ۱ فروردین ۱۴۰۶ • ۰۰:۰۵");
  assert.match(iran.when("2025-03-20T20:29:00Z"), /۳۰ اسفند ۱۴۰۳ • ۲۳:۵۹/);
  assert.match(iran.when("2025-03-20T20:30:00Z"), /۱ فروردین ۱۴۰۴ • ۰۰:۰۰/);
  const shopWeek = { open: true, start: "09:00", end: "18:00",
    week: [null, null, null, null, null, {start:"20:00", end:"02:00"}, "closed"] };
  const atTehran = iso => workingHours(shopWeek, new Date(iso + "+03:30"), true);
  assert.equal(atTehran("2025-03-20T19:59").open, false);
  assert.equal(atTehran("2025-03-20T20:00").open, true);
  assert.equal(atTehran("2025-03-21T00:00").today, 6);
  assert.equal(atTehran("2025-03-21T00:00").open, false);
  assert.deepEqual(atTehran("2025-03-21T12:00").schedule[6], []);
  shopWeek.week[6] = { start: "22:00", end: "01:00" };
  assert.equal(atTehran("2025-03-21T01:59").open, true);
  assert.equal(atTehran("2025-03-21T02:00").open, false);
  assert.equal(atTehran("2025-03-22T00:59").open, true);
  assert.equal(atTehran("2025-03-22T01:00").open, false);
  assert.equal(atTehran("2025-03-22T09:00").open, true);
  assert.equal(atTehran("2025-03-22T18:00").open, false);
  shopWeek.week[0] = "all";
  assert.equal(atTehran("2025-03-22T22:00").open, true);
  shopWeek.open = false;
  assert.equal(atTehran("2025-03-22T22:00").open, false);
  const manifest = await (await real(base + "/design/app.webmanifest")).json();
  assert.equal(manifest.name, "سقز فود");
  assert.equal(manifest.short_name, "سقز فود");
  assert.equal((await post("site")).name, "سقز فود");
  assert.equal(manifest.display, "standalone");
  const logo = await real(base + "/design/saqqez-logo.png");
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get("content-type"), "image/png");
  const worker = await real(base + "/sw.js");
  assert.match(worker.headers.get("content-type"), /javascript/);
  const version = await (await real(base + "/version")).text();
  assert.ok((await worker.text()).includes("kurdfood-" + version));
  assert.ok(
    (await (await real(base)).text()).includes(
      'name="release" content="' + version + '"',
    ),
  );
  for (const icon of manifest.icons) {
    const r = await real(base + icon.src);
    assert.equal(r.headers.get("content-type"), "image/png");
    assert.equal(
      Buffer.from(await r.arrayBuffer()).readUInt32BE(16),
      parseInt(icon.sizes),
    );
  }
  async function login(phone) {
    assert.ok((await post("otp", { phone })).sent);
    await post("verify", { phone, code: "000000" }, 403);
    const { token } = await post("verify", { phone, code });
    await post("verify", { phone, code }, 403);
    return token;
  }
  const token = await login(phone),
    other = await login("09120000001");
  await post("register", { token, name: "test" });
  const { id } = (await post("vendor", { token })).shops[0];
  const shop = {
    id,
    name: "test",
    open: true,
    approved: true,
    minutes: 20,
    category: "test",
    delivery: 10,
    mode: "percent",
    rate: 8,
    fee: 90,
    items: [{ name: "test", price: 100 }],
  };
  await post("shop", { ...shop, token: other }, 403);
  await post("shop", { ...shop, token });
  assert.equal((await post("menu")).length, 0);
  await post("shop", { ...shop, key });
  assert.equal((await post("menu")).length, 1);
  const order = {
    shop: id,
    phone,
    address: "test",
    qty: [1],
    total: 110,
    token,
  };
  await post("buy", { ...order, total: 10 }, 400);
  const { orderRevision: since } = await post("vendor", { token });
  assert.deepEqual(await post("vendor", { token, since }), { unchanged: true });
  await post("vendor", { token: other, since }, 400);
  const closedWeek = Array(7).fill("closed");
  await post("shop", { ...shop, key, week: [null] }, 400);
  await post("shop", { ...shop, key, week: Array(7).fill({start:"25:00",end:"10:00"}) }, 400);
  await post("shop", { ...shop, key, week: closedWeek, mode:"fixed", rate:undefined });
  assert.equal((await post("vendor", { token })).shops[0].rate, 0);
  await post("shop", { ...shop, key, fee:undefined });
  assert.deepEqual((await post("vendor", { token })).shops[0].week, closedWeek);
  assert.equal((await post("vendor", { token })).shops[0].fee, 0);
  assert.equal((await post("menu"))[0].open, false);
  await post("buy", order, 400);
  await post("shop", { ...shop, key, week: Array(7).fill(null) });
  const o = await post("buy", order);
  assert.equal((await post("vendor", { token, since })).orders[0].id, o.id);
  await post("status", { ...o, status: "تأیید", token: other }, 403);
  for (const status of ["تأیید", "ارسال", "تحویل"])
    await post("status", { ...o, status, token, received: 110 });
  await post("review", { ...o, token, stars: 5, text: "test" });
  assert.equal((await post("menu"))[0].reviews.length, 1);
  await post("shop", { ...shop, key, mode: "fixed" });
  await post("renew", { id, key });
  assert.ok((await post("history", { key })).length >= 10);
  const pin = { lat: 36.249, lng: 46.273 };
  const zone = { ...pin, name: "محله نمونه", radius: 1000, fee: 40 };
  await post("shop", { ...shop, key, zones: [{ ...zone, radius: -1 }] }, 400);
  await post("shop", {
    ...shop,
    key,
    zones: [zone, { ...zone, fee: 20, radius: 500 }],
  });
  assert.equal((await post("quote", { shop: id, pin })).fee, 20);
  assert.equal(
    (await post("quote", { shop: id, pin: { ...pin, lat: 36.256 } })).fee,
    40,
  );
  const outside = { ...pin, lat: 36.28 };
  assert.ok((await post("quote", { shop: id, pin: outside })).outside);
  await post("buy", { ...order, pin: outside }, 400);
  await post("buy", order, 400);
  await post("buy", { ...order, pin, fee: 10 }, 400);
  await post("buy", { ...order, pin, total: 120 });
  assert.equal(
    (await post("vendor", { token })).orders[0].shipping.zone,
    zone.name,
  );
  await post("shop", { ...shop, token, courier: "invalid" }, 400);
  await post("shop", { ...shop, token, courier: "platform" });
  assert.equal((await post("menu"))[0].courier, "platform");
  await post("buy", { ...order, pin, total: 120, courier: "restaurant" }, 400);
  const addressDetails = "ساختمان باران، پلاک ۱۲، واحد ۴";
  await post("buy", { ...order, pin, total: 120, courier: "platform", addressDetails: "x".repeat(301) }, 400);
  const delivery = await post("buy", {
    addressDetails: " " + addressDetails + " ",
    ...order,
    pin,
    total: 120,
    courier: "platform",
  });
  await post("shop", { ...shop, token, courier: "restaurant" });
  assert.equal((await post("track", delivery)).courier, "platform");
  assert.equal((await post("track", o)).courier, "restaurant");

  assert.equal((await post("track", delivery)).addressDetails, undefined);
  const driver = "09120000002",
    rider = await login(driver);
  const job = { ...delivery, token: rider };
  await post("driverJoin", { token: rider, name: "پیک" });
  await post("status", { ...delivery, token, status: "تأیید" });
  await post("assign", { key, ...delivery, driver }, 400);
  await post("approveDriver", { key, id: driver, approved: true });
  await post("assign", { key, ...o, driver }, 400);
  await post("assign", { key, ...delivery, driver });
  assert.equal((await post("driver", { token: rider })).orders.length, 1);
  await post("status", { ...delivery, token, status: "ارسال" }, 400);
  await post("start", { ...delivery, token: other }, 400);
  assert.equal((await post("driver", { token: rider })).orders[0].addressDetails, addressDetails);
  await post("start", job);
  await post("position", { ...job, pin });
  await post("live", { ...delivery, token: other }, 400);
  assert.equal((await post("live", { ...delivery, token })).pos.lat, pin.lat);
  await post("sendDelivery", job);
  await post("verify", { phone, code }, 403);
  await post("complete", { ...job, received: 120, code: "000000" }, 400);
  await post("complete", { ...job, code }, 400);
  await post("complete", { ...job, code, received: 120 });
  await post("complete", { ...job, code }, 400);
  await post("live", { ...delivery, token }, 400);
  const payout = { key, ...delivery, receipt: "test" };
  await post("settle", payout);
  await post("settle", payout, 400);
  const done = (await post("driver", { token: rider })).orders[0];
  assert.ok(done.paid && done.fee === 20 && !done.address && !done.addressDetails);
  await post("settings", { token }, 403);
  await post("saveSettings", { token }, 403);
  await post("checkNeshan", {token}, 403);
  assert.match((await post("checkNeshan", {key})).message, /کلید/);
  const config = await post("settings", { key });
  const secret = randomUUID();
  const changed = {
    ...config,
    key,
    newToken: secret,
    pos: true,
    NESHAN_WEB_KEY: "web.example",
  };
  const reply = await post("saveSettings", changed);
  assert.ok(reply.hasToken && !JSON.stringify(reply).includes(secret));
  assert.equal(process.env.FARAZ_TOKEN, secret);
  await post("saveSettings", { ...reply, key, newToken: "" });
  assert.equal(process.env.FARAZ_TOKEN, secret);
  assert.ok(!JSON.stringify(await post("history", { key })).includes(secret));
  assert.ok(
    (await (await real("http://127.0.0.1:31877")).text()).includes(
      "web.example",
    ),
  );
  assert.ok(
    (
      await post("saveSettings", {
        ...changed,
        FARAZ_PATTERN: changed.FARAZ_DELIVERY_PATTERN,
      })
    ).error,
  );
  const lookup = { token, shop: id, pin };
  await post("reverseAddress", { ...lookup, token: "" }, 400);
  await post("reverseAddress", { ...lookup, pin: {lat: 123, lng: 25} }, 400);
  assert.ok((await post("reverseAddress", lookup)).message);
  const service = "service." + randomUUID();
  const configured = await post("saveSettings", { ...reply, key, newReverseKey: service });
  assert.ok(configured.hasReverseKey && !JSON.stringify(configured).includes(service));
  assert.ok((await post("saveSettings", { ...reply, key })).hasReverseKey);
  assert.ok(!JSON.stringify(await post("history", { key })).includes(service));
  assert.ok(!(await (await real(base)).text()).includes(service));
  await post("orderDemo", { action: "enable", token }, 400);
  const control = action => post("orderDemo", { key, action });
  assert.equal((await control("status")).access, "");
  const sitePage = await (await real(base + "/")).text();
  const demoPage = await real(base + "/demo/");
  assert.equal(demoPage.headers.get("cache-control"), "no-store");
  assert.ok((await demoPage.text()) === sitePage, "Demo must serve the current storefront");
  assert.ok(sitePage.includes('id="addressDetails"'));
  const { access } = await control("enable");
  assert.ok(access && (await control("status")).access === access);
  assert.ok(!JSON.stringify(await post("history", { key })).includes(access));
  async function demo(path, body = {}, status = 200, link = access) {
    const response = await real(base + "/demo/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Demo-Access": link },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, path);
    return response.json();
  }
  await demo("menu", {}, 403, "");
  assert.equal((await demo("me")).phone, "09000000000");
  const [baran] = await demo("menu");
  assert.ok(baran.open && baran.id !== id);
  assert.ok((await demo("settings", { key })).error);
  assert.ok((await demo("systemUpdate", { key })).error);
  const demoOrder = { phone: "09000000000", shop: baran.id, address: "آزمایش", addressDetails, pin,
    qty: baran.items.map((_, i) => Number(!i)), total: baran.items[0].price + baran.delivery };
  assert.ok((await demo("buy", { ...demoOrder, payment: "zibal" })).error);
  const testOrder = await demo("buy", demoOrder);
  assert.equal((await demo("vendor")).orders[0].id, testOrder.id);
  assert.equal((await demo("me")).orders[0].id, testOrder.id);
  for (const role of ["me", "vendor"]) {
    const saved = (await demo(role)).orders[0];
    assert.equal(saved.address, demoOrder.address);
    assert.equal(saved.addressDetails, addressDetails);
  }
  await post("track", testOrder, 400);
  assert.ok(!(await post("menu")).some(shop => shop.id === baran.id));
  const previousFetch = global.fetch;
  try {
    global.fetch = async (url, opts) => {
      assert.equal(url, "https://api.neshan.org/v5/reverse?lat=36.249&lng=46.273");
      assert.equal(opts.headers["Api-Key"], service);
      return Response.json({ formatted_address: "سقز، خیابان نمونه" });
    };
    assert.equal((await post("checkNeshan", {key})).address, "سقز، خیابان نمونه");
    assert.deepEqual(await post("reverseAddress", lookup), { address: "سقز، خیابان نمونه" });
    assert.equal((await demo("reverseAddress", demoOrder)).address, "سقز، خیابان نمونه");
    global.fetch = async () => Response.json({status:"OK",city:"سقز",neighbourhood:"محله",route_name:"خیابان نمونه"});
    assert.equal((await demo("reverseAddress", demoOrder)).address, "سقز، محله، خیابان نمونه");
    assert.equal((await post("reverseAddress", { ...lookup, pin: outside })).address, "سقز، محله، خیابان نمونه");
    await post("buy", { ...order, pin: outside, address: "سقز، محله، خیابان نمونه" }, 400);
    global.fetch = async () => Response.json({city:"سقز"});
    assert.ok(!(await post("reverseAddress", lookup)).address);
    global.fetch = async () => new Response("", {status: 403});
    assert.match((await post("reverseAddress", lookup)).message, /دسترسی/);
    assert.match((await post("checkNeshan", {key})).message, /HTTP 403/);
    global.fetch = async () => new Response("", {status: 429});
    assert.ok((await post("reverseAddress", lookup)).message);
  } finally {
    global.fetch = previousFetch;
  }
  assert.equal((await post("saveSettings", { ...reply, key, removeReverseKey: true })).hasReverseKey, false);
  assert.ok((await demo("reverseAddress", demoOrder)).message);
  await control("disable");
  await demo("me", {}, 403);
  const rotated = (await control("enable")).access;
  assert.notEqual(rotated, access);
  await demo("me", {}, 403);
  assert.equal((await demo("me", {}, 200, rotated)).orders[0].id, testOrder.id);
  await control("disable");
  const card = await post("buy", { ...order, pin, total: 120, payment: "pos" });
  assert.equal((await post("track", card)).payment, "pos");
  await post("saveSettings", { ...reply, key, pos: false });
  await post("buy", { ...order, pin, total: 120, payment: "pos" }, 400);
  assert.ok((await post("track", delivery)).collectedAt);

  const site = await post("site");
  await post("siteSave", { ...site, token }, 403);
  await post("siteSave", {
    ...site,
    key,
    cities: ["سقز", "بانه"],
    name: "test",
  });
  assert.equal((await post("site")).cities.length, 2);
  await post("block", { key, phone, blocked: true });
  assert.ok((await post("me", { token })).error);
  await post("block", { key, phone, blocked: false });
  await post("shop", { ...shop, key, start: "28:00", end: "09:00" }, 400);
  await post("shop", { ...shop, key, open: false });
  assert.equal((await post("menu"))[0].open, false);
  await post("buy", { ...order, pin, total: 120 }, 400);
  await post("shop", { ...shop, key, discount: 20, until: Date.now() + 60000 });
  assert.equal((await post("menu"))[0].items[0].price, 80);
  await post("buy", { ...order, pin, total: 120 }, 400);
  await post("buy", { ...order, pin, total: 100 });
  await post("shop", { ...shop, key, discount: 20, until: Date.now() - 1 });
  assert.equal((await post("menu"))[0].items[0].price, 100);
  await post("upload", { token: other, jpeg: "AAAA" }, 400);
  const gatewaySecret = randomUUID();
  await post("gatewaySave", {
    key,
    enabled: true,
    origin: "https://example.ir",
    merchant: gatewaySecret,
  });
  await post("gateway", { token }, 403);
  assert.ok((await post("paymentOptions", { token })).online);
  const mocks = new Map();
  let track = 1000;
  global.fetch = async (url, opt) => {
    const p = JSON.parse(opt.body);
    assert.equal(p.merchant, gatewaySecret);
    if (url.endsWith("/request")) {
      assert.equal(p.callbackUrl, "https://example.ir/zibal/return");
      const trackId = ++track;
      mocks.set(trackId, {
        amount: p.amount,
        orderId: p.orderId,
        refNumber: trackId,
        status: 1,
        result: 100,
      });
      return Response.json({ result: 100, trackId });
    }
    return Response.json(mocks.get(+p.trackId));
  };
  const callback = async (id) =>
    (
      await real(
        "http://127.0.0.1:31877/zibal/return?success=1&trackId=" + id,
        { redirect: "manual" },
      )
    ).headers.get("location");
  const z = await post("buy", { ...order, pin, total: 120, payment: "zibal" });
  assert.equal(mocks.get(track).amount, 1200);
  await post("track", { id: z.id }, 400);
  const m = mocks.get(track);
  m.amount = 12;
  assert.match(await callback(track), /pending/);
  m.amount = 1200;
  m.status = 0;
  assert.match(await callback(track), /pending/);
  m.status = 1;
  assert.match(await callback(track), /paid/);
  await callback(track);
  assert.equal(
    (await post("vendor", { token })).orders.filter((x) => x.id === z.id)
      .length,
    1,
  );
  await post("status", { key, id: z.id, status: "لغو" });
  await post("status", { key, id: z.id, status: "لغو" }, 400);
  await callback(track);
  assert.equal((await post("money", { token })).balance, 120);
  const walletOrder = await post("buy", {
    ...order,
    pin,
    total: 120,
    payment: "wallet",
  });
  for (const status of ["تأیید", "ارسال", "تحویل"])
    await post("status", { key, id: walletOrder.id, status });
  assert.equal((await post("money", { token, shop: id })).balance, 120);
  assert.equal((await post("money", { token })).balance, 0);
  const charge = await post("charge", { token, amount: 50000 });
  await Promise.all([callback(track), callback(track)]);
  assert.equal((await post("money", { token })).balance, 50000);
  assert.ok((await post("receipt", { id: charge.id, token })).charge);
  await post("receipt", { id: charge.id, token: other }, 400);
  const w = { token, amount: 45000, iban: "IR062960000000100324200001" };
  await post("withdraw", w);
  assert.equal((await post("money", { token })).balance, 5000);
  await post("withdraw", w, 400);
  const withdrawal = (await post("finance", { key })).withdrawals[0];
  await post("payout", { key, id: withdrawal.id, accept: false });
  assert.equal((await post("money", { token })).balance, 50000);
  assert.ok(
    !JSON.stringify(await post("history", { key })).includes(gatewaySecret),
  );
  const future = Date.now() + 86400000;
  const event = {
    shop: id,
    type: "مراسم هفتگی",
    capacity: 8,
    start: future,
    price: 200000,
    title: "جشن",
    description: "شام",
  };
  await post("eventSave", { ...event, token: other }, 400);
  const weekly = await post("eventSave", { ...event, token });
  const cake = await post("eventSave", { ...event, type: "تولد", token });
  assert.equal(
    (await post("catalog")).events.find((x) => x.id === weekly.id).slots.length,
    12,
  );
  const request = await post("booking", {
    id: weekly.id,
    time: future,
    count: 6,
    token: other,
  });
  assert.equal(request.total, 1200000);
  assert.ok(
    (await post("booking", { id: cake.id, time: future, count: 3, token }))
      .error,
  );
  await post(
    "reservationStatus",
    { id: request.id, token: other, status: "تأیید" },
    400,
  );
  await post("reservationStatus", { id: request.id, token, status: "تأیید" });
  await post("reservationStatus", {
    id: request.id,
    token: other,
    status: "لغو",
  });
  assert.equal((await post("catalog")).events[0].slots[0].left, 8);
  const ad = await post("adSave", {
    key,
    shop: id,
    start: 1,
    end: future,
    cost: 500,
    title: "ویژه",
    featured: true,
  });
  await post("impression", { id: ad.id, click: true });
  assert.equal((await post("campaigns", { key })).ads[0].clicks, 1);
  await post("disable", { key, id: ad.id, kind: "ad" });
  assert.equal((await post("catalog")).ads.length, 0);
  await post("features", {
    key,
    booking: true,
    ads: true,
    club: true,
    coupons: true,
    points: 1,
    invite: 100,
    birthday: 0,
  });
  await post("clubSave", { token, birth: "2023-02-29" }, 400);
  const referral = (await post("club", { token })).code;
  await post("clubSave", { token: other, ref: referral });
  await post("couponSave", {
    key,
    code: "HELLO",
    kind: "delivery",
    min: 1,
    value: 0,
    limit: 10,
    end: future,
    first: true,
    share: 100,
  });
  const trial = {
    ...order,
    token: other,
    phone: "09120000001",
    pin,
    coupon: "hello",
    total: 100,
  };
  assert.equal((await post("estimate", trial)).total, 100);
  const first = await post("buy", trial);
  assert.ok((await post("estimate", trial)).error);
  for (const status of ["تأیید", "ارسال", "تحویل"])
    await post("status", { key, id: first.id, status, received: 100 });
  assert.equal((await post("club", { token: other })).balance, 100);
  assert.equal((await post("club", { token })).balance, 100);
  assert.equal(
    (await post("estimate", { ...order, pin, useCredit: true })).total,
    20,
  );
  await post("features", {
    key,
    booking: false,
    ads: false,
    club: false,
    coupons: false,
    points: 0,
    invite: 0,
    birthday: 0,
  });
  assert.equal((await post("catalog")).events.length, 0);
  await post(
    "booking",
    { id: weekly.id, time: future, count: 1, token: other },
    400,
  );
  assert.ok((await post("estimate", { ...order, pin, coupon: "HELLO" })).error);
  const region = {
    name: "بانه",
    center: { lat: 35.99, lng: 45.89 },
    neighborhoods: ["مرکز"],
  };
  await post("regionSave", { ...region, token }, 400);
  await post("regionSave", { ...region, key });
  assert.equal(
    (await post("site")).regions.find((r) => r.id === region.name).center.lat,
    35.99,
  );
  await post("regionSave", {
    key,
    name: "سقز",
    paused: true,
    neighborhoods: [],
  });
  assert.equal((await post("menu")).length, 0);
  await post("buy", { ...order, pin, total: 120 }, 400);
  assert.equal((await post("track", first)).status, "تحویل");
  await post("regionSave", {
    key,
    name: "سقز",
    paused: false,
    neighborhoods: [],
  });
  assert.equal((await post("menu")).length, 1);
  const chat = await post("send", {
    token: other,
    order: first.id,
    body: "customer text",
  });
  await post("thread", { token: rider, id: chat.id }, 400);
  await post("send", { token: rider, id: chat.id, body: "x" }, 400);
  await post("thread", { key, id: chat.id }, 400);
  await post("send", { token, id: chat.id, body: "restaurant reply" });
  const messages = (await post("thread", { token: other, id: chat.id }))
    .messages;
  assert.equal(messages.length, 2);
  assert.equal(messages[1].mine, false);
  const ticket = await post("send", {
    token: other,
    city: "بانه",
    title: "پیگیری",
    body: "support",
  });
  await post("thread", { token, id: ticket.id }, 400);
  await post("send", { key, id: ticket.id, body: "response" });
  await post("resolve", { key, id: ticket.id, closed: true });
  await post("send", { token: other, id: ticket.id, body: "closed" }, 400);
  await post("resolve", { token: other, id: ticket.id, closed: false });
  const recipient = await post("inbox", { token: other });
  assert.ok(recipient.count);
  await post("seen", { token: rider, seq: recipient.items[0].seq });
  assert.equal((await post("inbox", { token: other })).count, recipient.count);
  await post("seen", { token: other, seq: recipient.items[0].seq });
  assert.equal((await post("inbox", { token: other })).count, 0);
  assert.ok(
    !JSON.stringify(await post("history", { key })).includes("customer text"),
  );
  await post("buy", { ...order, pin, city: "بانه", total: 120 }, 400);
  assert.ok((await post("shop", { ...shop, token, city: "بانه" })).error);
  const extras = [
    { name: "نان اضافه", price: 5, limit: 3 },
    { name: "قاشق", price: 0, limit: 2 },
  ];
  await post("shop", { ...shop, token, extras });
  const [bread, spoon] = (await post("menu"))[0].extras;
  const withExtras = {
    ...order,
    pin,
    extras: [
      { id: bread.id, qty: 2, price: 0 },
      { id: spoon.id, qty: 1 },
    ],
    total: 130,
    note: "بدون پیاز",
  };
  assert.equal((await post("estimate", withExtras)).total, 130);
  await post("buy", { ...withExtras, total: 120 }, 400);
  await post("buy", { ...withExtras, note: "x".repeat(501) }, 400);
  await post("buy", { ...withExtras, extras: [{ id: bread.id, qty: 4 }] }, 400);
  await post(
    "buy",
    {
      ...withExtras,
      extras: [
        { id: bread.id, qty: 1 },
        { id: bread.id, qty: 1 },
      ],
    },
    400,
  );
  const added = await post("buy", withExtras);
  await post("shop", { ...shop, token, extras: [] });
  await post("buy", withExtras, 400);
  const snapshot = (await post("vendor", { token })).orders.find(
    (x) => x.id === added.id,
  );
  assert.equal(snapshot.extraTotal, 10);
  assert.equal(snapshot.extras[0].price, 5);
  assert.equal(snapshot.note, withExtras.note);
  const variants = [
    { name: "پیتزا", size: "کوچک", price: 100 },
    { name: "پیتزا", size: "بزرگ", combo: "با نوشابه", price: 200 },
    { name: "برگر", price: 80, sold: true },
  ];
  const pizza = { ...shop, token, storeType: "فست‌فود", category: "پیتزا", items: variants };
  await post("shop", { ...pizza, storeType: "invalid" }, 400);
  await post("shop", { ...pizza, items: [...variants, variants[0]] }, 400);
  await post("shop", pizza);
  const fast = (await post("menu")).find(x => x.id === shop.id);
  assert.equal(fast.storeType, pizza.storeType);
  assert.equal(fast.items[1].name, "پیتزا • بزرگ • با نوشابه");
  const combo = { ...order, pin, qty: [0,1,0], selectedNames: [fast.items[1].name], total: 220 };
  await post("estimate", { ...combo, selectedNames: ["پیتزا"] }, 400);
  await post("estimate", { ...combo, qty: [0,0,1], selectedNames: ["برگر"] }, 400);
  assert.equal((await post("estimate", combo)).total, combo.total);
  await post("buy", combo);
  await post("logout", { token });
  await post("me", { token }, 400);
  async function backup(action, headers = {}, body, status = 200) {
    const response = await real(base + "/backup/" + action, {
      method: "POST", headers: { "x-backup-key": key, ...headers }, body,
    });
    assert.equal(response.status, status, action);
    return response;
  }
  await backup("list", { "x-backup-key": "wrong" }, undefined, 403);
  const media = await post("upload", { key, jpeg: "/9j/AA==" });
  const { name } = await (await backup("create")).json();
  const named = { "x-backup-name": name };
  const confirmation = { "x-confirm-restore": "restore" };
  const file = Buffer.from(await (await backup("download", named)).arrayBuffer());
  assert.ok(!file.includes("SQLite format"));
  const old = await post("site");
  await post("siteSave", { ...old, key, name: "new site" });
  await backup("restore", named, undefined, 400);
  const corrupt = Buffer.from(file);
  corrupt[15] ^= 1;
  await backup("upload", confirmation, corrupt, 400);
  assert.equal((await post("site")).name, "new site");
  const { safety } = await (await backup("upload", confirmation, file)).json();
  assert.equal((await post("site")).name, old.name);
  assert.equal(Buffer.from(await (await real(base + media)).arrayBuffer()).toString("base64"), "/9j/AA==");
  assert.ok((await (await backup("list")).json()).some(x => x.name === safety));
  await backup("restore", { ...confirmation, "x-backup-name": safety });
  assert.equal((await post("site")).name, "new site");
  console.log("Integration passed");
} finally {
  server.close();
  rmSync(backupFolder, { recursive: true });
}
