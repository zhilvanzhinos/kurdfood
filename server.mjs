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
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT OR REPLACE INTO records VALUES (?,?,?)").run(
      kind,
      obj.id,
      data,
    );
    db.prepare(
      "INSERT INTO history(actor,kind,id,previous,current) VALUES(?,?,?,?,?)",
    ).run(actor, kind, obj.id, audit(old), audit(obj));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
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
  check(b.received === o.total);
  return { collectedAt: new Date().toISOString(), collectedAmount: o.total };
}

const version = "0.4.1";
save(
  "release",
  { id: version, notes: "تنظیمات فراز و نشان در مدیریت، پرداخت هنگام تحویل" },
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
function active(s) {
  return (
    s?.open &&
    s.approved !== false &&
    (s.mode !== "fixed" || !s.expires || Date.parse(s.expires) > Date.now())
  );
}
function api(path, b, ip) {
  check(b && typeof b === "object" && !Array.isArray(b));
  if (["/otp", "/verify", "/logout"].includes(path)) return auth(path, b, ip);
  const user = identify(b.token);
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
      .filter(active)
      .map(
        ({
          id,
          name,
          items,
          delivery,
          courier = "restaurant",
          zones,
          minutes,
          category,
          image,
        }) => ({
          id,
          name,
          items,
          delivery,
          courier,
          zones,
          minutes,
          category,
          image,
          reviews: list("review")
            .filter((x) => x.shop === id)
            .map(({ stars, text }) => ({ stars, text })),
        }),
      );
  if (path === "/paymentOptions") return { pos };
  if (path === "/track") {
    const o = get("order", str(b.id));
    check(o);
    return {
      payment: o.payment,
      collectedAt: o.collectedAt,
      courier: o.courier,
      status: o.status,
      total: o.total,
    };
  }
  if (path === "/buy") {
    const payment = b.payment ?? "cash";
    check(payment === "cash" || (pos && payment === "pos"));
    const s = get("shop", str(b.shop));
    check(
      user &&
        user === b.phone &&
        active(s) &&
        Array.isArray(b.qty) &&
        b.qty.length === s.items.length,
    );
    const items = s.items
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
    save(
      "order",
      {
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
      },
      "customer:" + user,
    );
    return { id };
  }
  const a = Buffer.from(String(b.key || "")),
    k = Buffer.from(key);
  const admin = a.length === k.length && timingSafeEqual(a, k);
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
    const photo = (v) =>
      v && typeof v === "string" && v.startsWith("https://") ? str(v, 500) : "";
    save(
      "shop",
      {
        owner: old?.owner || "",
        approved,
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
    if (req.method === "GET" && req.url === "/") {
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
        check(raw.length < 64000);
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
