import { auth, identify } from "./faraz.mjs";
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
const key = process.env.ADMIN_KEY;
if (!key || key.length < 24) throw Error("Set ADMIN_KEY (24+ characters)");
const db = new DatabaseSync(process.env.DB_PATH || "food.db");
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS records(kind TEXT,id TEXT,data TEXT,PRIMARY KEY(kind,id));
CREATE TABLE IF NOT EXISTS history(seq INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, actor TEXT,kind TEXT,id TEXT,previous TEXT,current TEXT);
CREATE TRIGGER IF NOT EXISTS immutable BEFORE UPDATE ON history BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER IF NOT EXISTS permanent BEFORE DELETE ON history BEGIN SELECT RAISE(ABORT,'immutable'); END;`);
const list = (k) =>
  db
    .prepare("SELECT data FROM records WHERE kind=? ORDER BY rowid DESC")
    .all(k)
    .map((r) => JSON.parse(r.data));
const get = (k, id) =>
  JSON.parse(
    db.prepare("SELECT data FROM records WHERE kind=? AND id=?").get(k, id)
      ?.data || "null",
  );
function save(kind, obj, actor) {
  const old = get(kind, obj.id),
    data = JSON.stringify(obj);
  if (JSON.stringify(old) === data) return;
  const outer = db.isTransaction;
  if (!outer) db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT OR REPLACE INTO records VALUES (?,?,?)").run(
      kind,
      obj.id,
      data,
    );
    db.prepare(
      "INSERT INTO history(actor,kind,id,previous,current) VALUES(?,?,?,?,?)",
    ).run(actor, kind, obj.id, audit(old), audit(obj));
    if (!outer) db.exec("COMMIT");
  } catch (e) {
    if (!outer) db.exec("ROLLBACK");
    throw e;
  }
}
import { verifyDelivery } from "./faraz.mjs";
const locations = new Map();
setInterval(() => {
  for (const [id, p] of locations)
    if (Date.now() - p.at >= 45000) locations.delete(id);
}, 15000).unref();
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
const secret = scryptSync(key, "kurdfood:faraz:v1", 32);
function seal(value) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", secret, iv);
  return Buffer.concat([
    iv,
    cipher.update(value, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}
function unseal(value) {
  const bytes = Buffer.from(value, "base64"),
    c = createDecipheriv("aes-256-gcm", secret, bytes.subarray(0, 12));
  c.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([
    c.update(bytes.subarray(12, -16)),
    c.final(),
  ]).toString();
}
const names = [
  "FARAZ_FROM",
  "FARAZ_PATTERN",
  "FARAZ_DELIVERY_PATTERN",
  "FARAZ_PARAM",
  "NESHAN_WEB_KEY",
];
const defaults = Object.fromEntries(
  names.map((k) => [k, process.env[k] || (k === "FARAZ_PARAM" ? "code" : "")]),
);
const originalToken = process.env.FARAZ_TOKEN || "";
let pos = false,
  locked = false;
function applySettings() {
  const config = get("settings", "services") || {};
  for (const k of names) process.env[k] = config[k] ?? defaults[k];
  pos = config.pos === true;
  locked = false;
  try {
    process.env.FARAZ_TOKEN = config.encrypted
      ? unseal(config.encrypted)
      : originalToken;
  } catch {
    locked = true;
    process.env.FARAZ_TOKEN = "";
  }
}
applySettings();
function settings() {
  return {
    ...Object.fromEntries(names.map((k) => [k, process.env[k]])),
    hasToken: !!process.env.FARAZ_TOKEN,
    locked,
    pos,
  };
}
function changeSettings(b) {
  const previous = get("settings", "services");
  const next = { id: "services", pos: b.pos === true };
  for (const k of names) {
    check(typeof b[k] === "string" && b[k].length <= 300);
    next[k] = b[k].trim();
  }
  const {
    FARAZ_FROM: from,
    FARAZ_PATTERN: login,
    FARAZ_DELIVERY_PATTERN: delivery,
    FARAZ_PARAM: param,
    NESHAN_WEB_KEY: map,
  } = next;
  if (from && !/^\+98\d{3,18}$/.test(from))
    return { error: "شماره خط را با ‎+98 و ارقام انگلیسی وارد کنید" };
  if (map && !/^web[.][a-zA-Z0-9._-]+$/.test(map))
    return { error: "کلید عمومی نشان باید با web. شروع شود" };
  if (login && login === delivery)
    return { error: "پترن ورود و تحویل باید متفاوت باشند" };
  if (
    !/^[a-zA-Z0-9_-]+$/.test(param) ||
    [login, delivery].some((v) => /\s/.test(v))
  )
    return { error: "شناسه‌ها و نام متغیر را بررسی کنید" };
  if (b.newToken) next.encrypted = seal(str(b.newToken, 4096));
  else if (previous?.encrypted) next.encrypted = previous.encrypted;
  save("settings", next, "admin");
  applySettings();
  return settings();
}
function audit(v) {
  if (!v?.encrypted) return JSON.stringify(v);
  const { encrypted, ...safe } = v;
  return JSON.stringify({ ...safe, token: "محفوظ" });
}
function collect(o, b) {
  if (prepaid(o)) return { deliveredAt: new Date().toISOString() };
  check(b.received === o.total);
  return { collectedAt: new Date().toISOString(), collectedAmount: o.total };
}

const version = "0.6.0";
save(
  "release",
  { id: version, notes: "زیبال، کیف پول، گزارش مالی و برداشت" },
  "system",
);
function check(ok) {
  if (!ok) throw Error("invalid");
}
function str(v, max = 100) {
  check(typeof v === "string" && v.trim() && v.length <= max);
  return v.trim();
}
function amount(n, max = 1e9) {
  check(Number.isSafeInteger(n) && n >= 0 && n <= max);
  return n;
}
function point(p) {
  check(
    Number.isFinite(p?.lat) &&
      Number.isFinite(p?.lng) &&
      Math.abs(p.lat) <= 90 &&
      Math.abs(p.lng) <= 180,
  );
  return { lat: p.lat, lng: p.lng };
}
function zones(v) {
  check(Array.isArray(v) && v.length <= 50);
  return v.map((z) => {
    const center = point(z);
    check(amount(z.radius, 50000) >= 50);
    return {
      ...center,
      name: str(z.name, 60),
      radius: z.radius,
      fee: amount(z.fee),
    };
  });
}
function quote(shop, destination) {
  const pin = destination == null ? null : point(destination);
  if (!shop.zones?.length) return { fee: shop.delivery, pin, zone: null };
  check(pin);
  const rad = Math.PI / 180;
  const matches = shop.zones
    .filter((z) => {
      const h =
        Math.sin(((pin.lat - z.lat) * rad) / 2) ** 2 +
        Math.cos(pin.lat * rad) *
          Math.cos(z.lat * rad) *
          Math.sin(((pin.lng - z.lng) * rad) / 2) ** 2;
      return 12742000 * Math.asin(Math.sqrt(Math.min(1, h))) <= z.radius;
    })
    .sort((a, b) => a.fee - b.fee);
  return matches.length
    ? { fee: matches[0].fee, zone: matches[0].name, pin }
    : null;
}
function listed(s) {
  return (
    s &&
    s.approved !== false &&
    s.items.length > 0 &&
    (s.mode !== "fixed" || !s.expires || Date.parse(s.expires) > Date.now())
  );
}
function active(s) {
  if (!listed(s) || !s.open) return false;
  if (!s.start || !s.end || s.start === s.end) return true;
  const now = new Date().toLocaleTimeString("en-GB", {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    minute: "2-digit",
  });
  return s.start < s.end
    ? now >= s.start && now < s.end
    : now >= s.start || now < s.end;
}
function priceList(s) {
  const off = s.until > Date.now() ? s.discount : 0;
  return s.items.map((x) => ({
    ...x,
    original: x.price,
    price: Math.max(1, Math.round((x.price * (100 - off)) / 100)),
  }));
}
const site = () =>
  get("site", "main") || {
    name: "کوردفود",
    color: "#d90964",
    cities: ["سقز"],
    categories: [],
    banners: [],
    logo: "",
  };
function photo(v) {
  if (!v) return "";
  check(
    typeof v === "string" &&
      (/^https:\/\//.test(v) || /^\/media\/[a-f0-9-]{36}$/.test(v)),
  );
  return str(v, 500);
}
function hours(v) {
  check(!v || (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)));
  return v || "";
}
db.exec("CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,bytes BLOB)");
function gateway() {
  const c = get("gateway", "zibal");
  if (!c?.enabled) return null;
  try {
    return { merchant: unseal(c.encrypted), origin: c.origin };
  } catch {
    return null;
  }
}
function prepaid(o) {
  return ["wallet", "zibal"].includes(o.payment);
}
function shares(o) {
  const driver = o.courier === "platform" ? o.shipping?.fee || 0 : 0;
  return {
    driver,
    platform: o.commission,
    restaurant: o.total - driver - o.commission,
  };
}
function ledger(user, shop) {
  const entries = [];
  for (const o of list("order")) {
    if (shop) {
      if (o.shopId === shop && o.status === "تحویل" && prepaid(o))
        entries.push({
          amount: shares(o).restaurant,
          at: o.deliveredAt || o.collectedAt,
          label: "سهم سفارش آنلاین",
          id: o.id,
        });
    } else if (o.phone === user) {
      if (o.payment === "wallet")
        entries.push({ amount: -o.total, at: o.at, label: "خرید", id: o.id });
      if (o.refundedAt)
        entries.push({
          amount: o.total,
          at: o.refundedAt,
          label: "بازگشت به کیف پول",
          id: o.id,
        });
    }
  }
  if (!shop)
    for (const p of list("charge"))
      if (p.phone === user)
        entries.push({
          amount: p.amount,
          at: p.at,
          label: "شارژ زیبال",
          id: p.id,
        });
  for (const w of list("withdrawal"))
    if (shop ? w.shop === shop : !w.shop && w.phone === user)
      entries.push({
        id: w.id,
        at: w.at,
        amount: w.state === "رد شده" ? 0 : -w.amount,
        label: "برداشت • " + w.state,
        receipt: w.receipt,
      });
  entries.sort((a, b) => b.at.localeCompare(a.at));
  return { entries, balance: entries.reduce((a, x) => a + x.amount, 0) };
}
async function zibal(endpoint, body) {
  const res = await fetch("https://gateway.zibal.ir/v1/" + endpoint, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("gateway");
  return res.json();
}
async function startPayment(phone, total, order) {
  const cfg = gateway();
  if (!cfg) return { error: "درگاه زیبال فعال نیست" };
  const id = order?.id || randomUUID();
  let r;
  try {
    r = await zibal("request", {
      merchant: cfg.merchant,
      amount: total * 10,
      orderId: id,
      callbackUrl: cfg.origin + "/zibal/return",
      description: order ? "خرید کوردفود" : "شارژ کیف پول کوردفود",
    });
  } catch {
    return { error: "ارتباط با زیبال برقرار نشد" };
  }
  if (
    r.result !== 100 ||
    !/^\d{1,20}$/.test(String(r.trackId)) ||
    get("transaction", String(r.trackId))
  )
    return { error: "درخواست پرداخت پذیرفته نشد" };
  const track = String(r.trackId);
  save(
    "transaction",
    {
      id: track,
      ref: id,
      phone,
      total,
      order,
      at: new Date().toISOString(),
      state: "pending",
      encrypted: seal(cfg.merchant),
    },
    "zibal",
  );
  return { id, redirect: "https://gateway.zibal.ir/start/" + track };
}
const verifying = new Set();
async function verifyPayment(track) {
  const p = get("transaction", track);
  if (!p || verifying.has(track)) return false;
  if (p.state === "paid") return true;
  verifying.add(track);
  try {
    const input = { merchant: unseal(p.encrypted), trackId: track };
    let r = await zibal("verify", input);
    if (r.result === 201) r = await zibal("inquiry", input);
    if (
      r.result !== 100 ||
      Number(r.amount) !== p.total * 10 ||
      String(r.orderId) !== p.ref ||
      Number(r.status) !== 1 ||
      !r.refNumber
    )
      return false;
    const at = new Date().toISOString();
    db.exec("BEGIN IMMEDIATE");
    try {
      if (get("transaction", track).state !== "paid") {
        const { encrypted, order, ...info } = p;
        save(
          "transaction",
          {
            ...info,
            state: "paid",
            reference: String(r.refNumber),
            verifiedAt: at,
          },
          "zibal",
        );
        if (order) {
          const current = get("shop", order.shopId);
          const expired =
            Date.now() - Date.parse(p.at) > 1800000 || !active(current);
          save(
            "order",
            {
              ...order,
              at,
              track,
              onlineAt: at,
              ...(expired ? { status: "لغو", refundedAt: at } : {}),
            },
            "zibal",
          );
        } else
          save(
            "charge",
            { id: p.ref, at, phone: p.phone, amount: p.total, track },
            "zibal",
          );
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return true;
  } catch {
    return false;
  } finally {
    verifying.delete(track);
  }
}
function ibanValid(n) {
  if (!/^IR\d{24}$/.test(n)) return false;
  return BigInt(n.slice(4) + "1827" + n.slice(2, 4)) % 97n === 1n;
}

function api(path, b, ip) {
  check(b && typeof b === "object" && !Array.isArray(b));
  if (path === "/site") return site();
  if (path === "/logout") return auth(path, b, ip);
  if (["/otp", "/verify"].includes(path)) {
    if (typeof b.phone === "string" && get("member", b.phone)?.blocked)
      return { error: "حساب غیرفعال است" };
    return auth(path, b, ip).then((r) => {
      if (r?.token && !get("member", r.phone))
        save("member", { id: r.phone, blocked: false }, r.phone);
      return r;
    });
  }
  const user = identify(b.token);
  if (user && get("member", user)?.blocked && b.key !== key)
    return { error: "حساب غیرفعال است" };
  const mine = () => list("shop").filter((x) => user && x.owner === user);
  if (path === "/me") {
    check(user);
    return {
      phone: user,
      profile: get("profile", user),
      shops: mine(),
      orders: list("order")
        .filter((x) => x.phone === user)
        .map(({ receipt, paid, driver, ...order }) => ({
          ...order,
          driver: !!driver,
        })),
    };
  }
  if (path === "/profile") {
    check(
      user &&
        Array.isArray(b.favorites) &&
        b.favorites.length <= 200 &&
        Array.isArray(b.addresses) &&
        b.addresses.length <= 20,
    );
    save(
      "profile",
      {
        id: user,
        favorites: b.favorites.map((x) => str(x)),
        addresses: b.addresses.map((x) => str(x, 400)),
      },
      user,
    );
    return true;
  }
  if (path === "/review") {
    const o = get("order", str(b.id));
    check(
      user &&
        o?.phone === user &&
        o.status === "تحویل" &&
        !get("review", o.id) &&
        amount(b.stars, 5) > 0,
    );
    save(
      "review",
      { id: o.id, shop: o.shopId, stars: b.stars, text: str(b.text, 300) },
      user,
    );
    return true;
  }
  if (path === "/register") {
    check(user && !mine().length);
    save(
      "shop",
      {
        owner: user,
        id: randomUUID(),
        approved: false,
        name: str(b.name),
        open: false,
        delivery: 0,
        rate: 0,
        fee: 0,
        mode: "percent",
        items: [],
      },
      user,
    );
    return true;
  }
  if (path === "/vendor") {
    check(user && mine().length);
    return {
      shops: mine(),
      orders: list("order").filter((o) =>
        mine().some((x) => x.id === o.shopId),
      ),
    };
  }

  if (path === "/quote") {
    const shop = get("shop", str(b.shop));
    check(active(shop));
    return quote(shop, b.pin) || { outside: true };
  }
  if (path === "/menu")
    return list("shop")
      .filter(listed)
      .map((s) => ({
        id: s.id,
        name: s.name,
        items: priceList(s),
        delivery: s.delivery,
        courier: s.courier || "restaurant",
        zones: s.zones,
        minutes: s.minutes,
        category: s.category,
        image: s.image,
        city: s.city || "سقز",
        open: active(s),
        start: s.start,
        end: s.end,
        location: s.location,
        discount: s.until > Date.now() ? s.discount : 0,
        until: s.until,
        reviews: list("review")
          .filter((x) => x.shop === s.id)
          .map(({ stars, text }) => ({ stars, text })),
      }));
  if (path === "/paymentOptions")
    return {
      pos,
      online: !!gateway(),
      balance: user ? ledger(user, null).balance : 0,
    };
  if (path === "/track") {
    const o = get("order", str(b.id));
    check(o);
    return {
      payment: o.payment,
      refundedAt: o.refundedAt,
      collectedAt: o.collectedAt,
      courier: o.courier,
      status: o.status,
      total: o.total,
    };
  }
  if (path === "/buy") {
    const payment = b.payment ?? "cash";
    check(
      prepaid({ payment }) || payment === "cash" || (pos && payment === "pos"),
    );
    const s = get("shop", str(b.shop));
    check(
      user &&
        user === b.phone &&
        active(s) &&
        Array.isArray(b.qty) &&
        b.qty.length === s.items.length,
    );
    const items = priceList(s)
      .map((x, i) => ({ ...x, qty: amount(b.qty[i], 30) }))
      .filter((x) => x.qty);
    const shipping = quote(s, b.pin);
    check(shipping);
    const courier = s.courier ?? "restaurant";
    check((b.courier ?? "restaurant") === courier);
    const subtotal = items.reduce((a, x) => a + x.price * x.qty, 0);
    check(
      items.every((x) => !x.sold) &&
        subtotal > 0 &&
        subtotal + shipping.fee === b.total &&
        /^09[0-9]{9}$/.test(b.phone) &&
        typeof b.phone === "string",
    );
    const id = randomUUID(),
      at = new Date().toISOString();
    const commission =
      s.mode === "percent" && at >= s.freeUntil
        ? Math.round((subtotal * s.rate) / 100)
        : 0;
    const order = {
      id,
      at,
      shop: s.name,
      shopId: s.id,
      items,
      subtotal,
      courier,
      shipping,
      payment,
      total: b.total,
      commission,
      address: str(b.address, 400),
      phone: b.phone,
      status: "جدید",
    };
    if (payment === "zibal") return startPayment(user, b.total, order);
    if (payment === "wallet") {
      if (ledger(user, null).balance < b.total)
        return { error: "اعتبار کیف پول کافی نیست" };
      order.onlineAt = at;
    }
    save("order", order, "customer:" + user);
    return { id };
  }
  const a = Buffer.from(String(b.key || "")),
    k = Buffer.from(key);
  const admin = a.length === k.length && timingSafeEqual(a, k);
  if (path === "/gateway" && admin) {
    const c = get("gateway", "zibal");
    return {
      enabled: !!gateway(),
      origin: c?.origin || "",
      configured: !!c?.encrypted,
    };
  }
  if (path === "/gatewaySave" && admin) {
    const old = get("gateway", "zibal");
    if (b.enabled) {
      let u;
      try {
        u = new URL(b.origin);
      } catch {
        return { error: "دامنه معتبر HTTPS وارد کنید" };
      }
      if (
        u.protocol !== "https:" ||
        u.origin !== b.origin ||
        (!b.merchant && !old?.encrypted)
      )
        return { error: "دامنه بدون مسیر و کد مرچنت لازم است" };
    }
    if (
      b.merchant &&
      (!/^[A-Za-z0-9._-]{3,180}$/.test(b.merchant) ||
        b.merchant.toLowerCase() === "zibal")
    )
      return { error: "مرچنت واقعی زیبال وارد کنید" };
    save(
      "gateway",
      {
        id: "zibal",
        enabled: b.enabled === true,
        origin: b.enabled ? b.origin : old?.origin || "",
        encrypted: b.merchant ? seal(str(b.merchant, 180)) : old?.encrypted,
      },
      "admin",
    );
    return true;
  }
  if (path === "/receipt") {
    const o = get("order", str(b.id)),
      c = get("charge", b.id);
    if (c && c.phone === user) return { charge: true, amount: c.amount };
    check(o && o.phone === user && o.payment === "zibal");
    return { amount: o.total, refund: !!o.refundedAt };
  }
  if (path === "/money") {
    check(user);
    const shop = b.shop ? str(b.shop) : null;
    if (shop) check(mine().some((x) => x.id === shop));
    return {
      ...ledger(user, shop),
      enabled: !!gateway(),
      pending: shop
        ? []
        : list("transaction")
            .filter((p) => p.phone === user && p.state === "pending")
            .map(({ id, total, at }) => ({ id, total, at })),
    };
  }
  if (path === "/charge") {
    check(user && amount(b.amount, 50000000) >= 10000);
    return startPayment(user, b.amount);
  }
  if (path === "/recheck") {
    const p = get("transaction", str(b.id));
    check(p && (admin || user === p.phone));
    return verifyPayment(p.id).then((paid) => ({ paid }));
  }
  if (path === "/withdraw") {
    check(user && amount(b.amount) > 0);
    const shop = b.shop ? str(b.shop) : null;
    if (shop) check(mine().some((x) => x.id === shop));
    if (!ibanValid(str(b.iban))) return { error: "شماره شبا معتبر نیست" };
    check(ledger(user, shop).balance >= b.amount);
    save(
      "withdrawal",
      {
        id: randomUUID(),
        phone: user,
        shop,
        amount: b.amount,
        iban: b.iban,
        at: new Date().toISOString(),
        state: "در انتظار",
      },
      user,
    );
    return true;
  }
  if (admin && path === "/finance") {
    return {
      withdrawals: list("withdrawal"),
      transactions: list("transaction").map(
        ({ encrypted, order, ...info }) => info,
      ),
    };
  }
  if (admin && path === "/payout") {
    const w = get("withdrawal", str(b.id));
    check(w?.state === "در انتظار" && typeof b.accept === "boolean");
    save(
      "withdrawal",
      {
        ...w,
        state: b.accept ? "پرداخت شد" : "رد شده",
        receipt: b.accept ? str(b.receipt) : "",
        processed: new Date().toISOString(),
      },
      "admin",
    );
    return true;
  }

  if (admin && path === "/siteSave") {
    const lines = (a) => {
      check(Array.isArray(a) && a.length <= 50);
      return [...new Set(a.map((t) => str(t, 60)))];
    };
    const cities = lines(b.cities);
    check(
      cities.length &&
        /^#[0-9a-f]{6}$/i.test(b.color) &&
        Array.isArray(b.banners) &&
        b.banners.length <= 12,
    );
    save(
      "site",
      {
        id: "main",
        cities,
        name: str(b.name, 40),
        color: b.color,
        logo: photo(b.logo),
        categories: lines(b.categories),
        banners: b.banners.map((x) => ({
          title: str(x.title, 80),
          image: photo(x.image),
          query: x.query ? str(x.query) : "",
        })),
      },
      "admin",
    );
    return true;
  }
  if (admin && path === "/block") {
    check(
      typeof b.phone === "string" &&
        /^09\d{9}$/.test(b.phone) &&
        typeof b.blocked === "boolean",
    );
    save("member", { id: b.phone, blocked: b.blocked }, "admin");
    return true;
  }
  if (path === "/upload") {
    check(admin || mine().some((s) => s.approved !== false));
    const bytes = Buffer.from(str(b.jpeg, 490000), "base64");
    check(
      bytes.length < 360000 &&
        bytes[0] === 255 &&
        bytes[1] === 216 &&
        bytes[2] === 255,
    );
    const id = randomUUID();
    db.prepare("INSERT INTO media VALUES(?,?)").run(id, bytes);
    save("upload", { id, size: bytes.length }, admin ? "admin" : user);
    return "/media/" + id;
  }
  if (admin && path === "/settings") return settings();
  if (admin && path === "/saveSettings") return changeSettings(b);
  if (path === "/driverJoin") {
    check(user && !get("driver", user));
    save("driver", { id: user, name: str(b.name, 70), approved: false }, user);
    return true;
  }
  if (path === "/driver") {
    check(user);
    const driver = get("driver", user);
    const orders = driver?.approved
      ? list("order")
          .filter(
            (o) =>
              o.driver === user &&
              o.courier === "platform" &&
              o.status !== "لغو",
          )
          .map((o) =>
            o.status === "تحویل"
              ? {
                  id: o.id,
                  shop: o.shop,
                  status: o.status,
                  paid: o.paid,
                  fee: o.shipping.fee,
                }
              : {
                  id: o.id,
                  status: o.status,
                  shop: o.shop,
                  shipping: o.shipping,
                  phone: o.phone,
                  address: o.address,
                  payment: o.payment,
                  total: o.total,
                },
          )
      : [];
    return { driver, orders };
  }
  if (admin && path === "/approveDriver") {
    const d = get("driver", str(b.id));
    check(d && typeof b.approved === "boolean");
    if (!b.approved)
      check(
        !list("order").some(
          (o) => o.driver === d.id && ["تأیید", "ارسال"].includes(o.status),
        ),
      );
    save("driver", { ...d, approved: b.approved }, "admin");
    return true;
  }
  if (admin && path === "/assign") {
    const o = get("order", str(b.id)),
      d = get("driver", str(b.driver));
    check(
      o?.courier === "platform" &&
        (o.status === "تأیید" || (o.status === "ارسال" && !o.driver)) &&
        d?.approved &&
        d.id !== o.phone,
    );
    save("order", { ...o, driver: d.id }, "admin");
    return true;
  }
  if (admin && path === "/settle") {
    const o = get("order", str(b.id));
    check(
      o?.driver && o.courier === "platform" && o.status === "تحویل" && !o.paid,
    );
    save(
      "order",
      { ...o, paid: new Date().toISOString(), receipt: str(b.receipt) },
      "admin",
    );
    return true;
  }
  if (path === "/live") {
    const o = get("order", str(b.id));
    check(user && o?.phone === user && o.driver && o.status === "ارسال");
    const pos = locations.get(o.id);
    return { pos: pos && Date.now() - pos.at < 45000 ? pos : null };
  }
  if (["/start", "/position", "/sendDelivery", "/complete"].includes(path)) {
    const o = get("order", str(b.id));
    check(
      user &&
        o?.driver === user &&
        o.courier === "platform" &&
        get("driver", user)?.approved,
    );
    if (path === "/start") {
      check(o.status === "تأیید");
      save("order", { ...o, status: "ارسال" }, user);
      return true;
    }
    check(o.status === "ارسال");
    if (path === "/position") {
      if (b.pin === null) locations.delete(o.id);
      else locations.set(o.id, { ...point(b.pin), at: Date.now() });
      return true;
    }
    if (path === "/sendDelivery")
      return auth("/otp", { phone: o.phone }, ip, o.id);
    const received = collect(o, b);
    check(verifyDelivery(o.id, b.code));
    save(
      "order",
      {
        ...o,
        ...received,
        status: "تحویل",
        deliveredAt: new Date().toISOString(),
      },
      user,
    );
    locations.delete(o.id);
    return true;
  }
  if (!admin) {
    if (!user || !["/shop", "/status"].includes(path)) return null;
    const id = path === "/shop" ? b.id : get("order", str(b.id))?.shopId;
    if (!mine().some((x) => x.id === id)) return null;
  }
  if (path === "/renew") {
    const x = get("shop", str(b.id));
    check(x && x.mode === "fixed");
    save(
      "shop",
      {
        ...x,
        expires: new Date(
          Math.max(Date.now(), Date.parse(x.expires) || 0) + 30 * 86400000,
        ).toISOString(),
      },
      "admin",
    );
    return true;
  }
  if (path === "/admin")
    return {
      members: list("member"),
      shops: list("shop"),
      drivers: list("driver"),
      orders: list("order"),
      version,
      releases: list("release"),
    };
  if (path === "/history")
    return db
      .prepare("SELECT * FROM history WHERE seq<? ORDER BY seq DESC LIMIT 50")
      .all(b.before || Number.MAX_SAFE_INTEGER);
  if (path === "/shop") {
    const old = b.id ? get("shop", str(b.id)) : null;
    if (!admin)
      Object.assign(b, { mode: old.mode, fee: old.fee, rate: old.rate });
    check(!b.id || old);
    check(
      ["fixed", "percent"].includes(b.mode) &&
        Array.isArray(b.items) &&
        b.items.length &&
        b.items.length <= 100,
    );
    const d = new Date(),
      day = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + 1, 1);
    d.setUTCDate(
      Math.min(
        day,
        new Date(
          Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
        ).getUTCDate(),
      ),
    );
    const courier = b.courier ?? old?.courier ?? "restaurant";
    check(["restaurant", "platform"].includes(courier));
    const approved = admin ? b.approved === true : old.approved;
    const city = b.city || old?.city || "سقز";
    check(site().cities.includes(city) || city === old?.city);
    check(!!b.start === !!b.end);
    save(
      "shop",
      {
        owner: old?.owner || "",
        approved,
        city,
        start: hours(b.start),
        end: hours(b.end),
        discount: amount(b.discount ?? 0, 90),
        until: amount(b.until ?? 0, Number.MAX_SAFE_INTEGER),
        location: b.location ? point(b.location) : null,
        minutes: amount(b.minutes, 240),
        category: str(b.category),
        image: photo(b.image),
        expires:
          b.mode === "fixed" && approved
            ? old?.expires || new Date(Date.now() + 2592000000).toISOString()
            : null,
        id: old?.id || randomUUID(),
        name: str(b.name),
        open: b.open === true,
        delivery: amount(b.delivery),
        courier,
        zones: zones(b.zones ?? old?.zones ?? []),
        mode: b.mode,
        rate: amount(b.rate, 100),
        fee: amount(b.fee),
        freeUntil: old?.freeUntil || (approved ? d.toISOString() : null),
        items: b.items.map((x) => ({
          name: str(x.name),
          image: photo(x.image),
          sold: x.sold === true,
          price: amount(x.price) || str(null),
        })),
      },
      admin ? "admin" : user,
    );
    return true;
  }
  if (path === "/status") {
    const o = get("order", str(b.id));
    check(
      o &&
        {
          جدید: ["تأیید", "لغو"],
          تأیید: ["ارسال", "لغو"],
          ارسال: ["تحویل", "لغو"],
        }[o.status]?.includes(b.status),
    );
    if (o.courier === "platform") check(["تأیید", "لغو"].includes(b.status));
    if (b.status === "لغو") locations.delete(o.id);
    save(
      "order",
      {
        ...o,
        ...(b.status === "تحویل" ? collect(o, b) : {}),
        ...(b.status === "لغو" && prepaid(o)
          ? { refundedAt: new Date().toISOString() }
          : {}),
        status: b.status,
      },
      admin ? "admin" : user,
    );
    return true;
  }
  check(false);
}
const template = readFileSync("index.html", "utf8");
function page() {
  const mapKey = process.env.NESHAN_WEB_KEY || "";
  return template.replace(
    "__NESHAN_WEB_KEY__",
    /^web[.][a-zA-Z0-9._-]+$/.test(mapKey) ? mapKey : "",
  );
}
export const server = http
  .createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self' https://*.neshan.org https://*.neshan.ir; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    );
    if (req.method === "GET" && /^\/media\/[a-f0-9-]{36}$/.test(req.url)) {
      const img = db
        .prepare("SELECT bytes FROM media WHERE id=?")
        .get(req.url.slice(7));
      if (!img) {
        res.statusCode = 404;
        return res.end();
      }
      res.setHeader("Content-Type", "image/jpeg");
      return res.end(img.bytes);
    }
    if (
      req.method === "GET" &&
      ["/design/font.woff2", "/design/theme.css", "/design/ui.js"].includes(
        req.url,
      )
    ) {
      res.setHeader(
        "Content-Type",
        req.url.endsWith(".js")
          ? "application/javascript"
          : req.url.endsWith(".css")
            ? "text/css"
            : "font/woff2",
      );
      return res.end(readFileSync(req.url.slice(1)));
    }
    if (
      req.method === "GET" &&
      ["/leaflet/leaflet.js", "/leaflet/leaflet.css"].includes(req.url)
    ) {
      res.setHeader(
        "Content-Type",
        req.url.endsWith(".js") ? "application/javascript" : "text/css",
      );
      return res.end(readFileSync(req.url.slice(1)));
    }
    if (req.method === "GET" && req.url.startsWith("/zibal/return?")) {
      const track = new URLSearchParams(req.url.split("?")[1]).get("trackId");
      const ok = /^\d{1,20}$/.test(track) && (await verifyPayment(track));
      const p = ok ? get("transaction", track) : null;
      const result = !ok
        ? "pending"
        : get("order", p.ref)?.refundedAt
          ? "credit"
          : "paid";
      res.writeHead(303, {
        Location: "/?payment=" + result + (ok ? "&tracking=" + p.ref : ""),
      });
      return res.end();
    }
    if (
      req.method === "GET" &&
      (req.url === "/" || req.url.startsWith("/?payment="))
    ) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(page());
    }
    res.setHeader("Content-Type", "application/json");
    try {
      check(
        req.method === "POST" &&
          req.headers["content-type"] === "application/json",
      );
      let raw = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        raw += part;
        check(raw.length < (req.url === "/upload" ? 500000 : 64000));
      }
      const result = await api(
        req.url,
        JSON.parse(raw),
        req.socket.remoteAddress,
      );
      if (result === null) res.statusCode = 403;
      res.end(JSON.stringify(result));
    } catch (e) {
      res.statusCode =
        e.message === "invalid" || e instanceof SyntaxError ? 400 : 500;
      res.end("null");
    }
  })
  .listen(Number(process.env.PORT || 3000));
