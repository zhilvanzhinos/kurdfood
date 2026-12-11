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
const { server } = await import("./server.mjs");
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
  const o = await post("buy", order);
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
  const delivery = await post("buy", {
    ...order,
    pin,
    total: 120,
    courier: "platform",
  });
  await post("shop", { ...shop, token, courier: "restaurant" });
  assert.equal((await post("track", delivery)).courier, "platform");
  assert.equal((await post("track", o)).courier, "restaurant");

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
  assert.ok(done.paid && done.fee === 20 && !done.address);
  await post("settings", { token }, 403);
  await post("saveSettings", { token }, 403);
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
  await post("logout", { token });
  await post("me", { token }, 400);
  console.log("Integration passed");
} finally {
  server.close();
}
