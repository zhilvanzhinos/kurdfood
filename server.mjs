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
    ).run(actor, kind, obj.id, JSON.stringify(old), data);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
const version = "0.2.0";
save(
  "release",
  { id: version, notes: "ورود فراز، پنل فروشنده، نظرات، اشتراک و حساب مشتری" },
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
      orders: list("order").filter((x) => x.phone === user),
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

  if (path === "/menu")
    return list("shop")
      .filter(active)
      .map(({ id, name, items, delivery, minutes, category, image }) => ({
        id,
        name,
        items,
        delivery,
        minutes,
        category,
        image,
        reviews: list("review")
          .filter((x) => x.shop === id)
          .map(({ stars, text }) => ({ stars, text })),
      }));
  if (path === "/track") {
    const o = get("order", str(b.id));
    check(o);
    return { status: o.status, total: o.total };
  }
  if (path === "/buy") {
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
    const subtotal = items.reduce((a, x) => a + x.price * x.qty, 0);
    check(
      items.every((x) => !x.sold) &&
        subtotal > 0 &&
        subtotal + s.delivery === b.total &&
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
    save("order", { ...o, status: b.status }, admin ? "admin" : user);
    return true;
  }
  check(false);
}
const html = readFileSync("index.html");
export const server = http
  .createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'",
    );
    if (req.method === "GET" && req.url === "/") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(html);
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
