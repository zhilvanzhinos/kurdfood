import { auth, identify, clearSessions, allow } from "./faraz.mjs";
import http from "node:http";
import { Worker, MessageChannel, parentPort, workerData } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
const inDemo = workerData?.orderDemo === true;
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
let orderRevision = randomUUID();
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
    alerts(kind, obj, old);
    if (kind === "order") {
      award(obj);
      orderRevision = randomUUID();
    }
    if (!outer) db.exec("COMMIT");
    if (kind === "order" && old?.status !== obj.status) {
      baskets.delete(obj.phone);
      queueMicrotask(() => notifyCustomer(obj.phone, "status", obj.status));
    }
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
let reverseKey = "";
let pos = false,
  locked = false;
function applySettings() {
  const config = get("settings", "services") || {};
  for (const k of names) process.env[k] = config[k] ?? defaults[k];
  try {
    reverseKey = config.reverseEncrypted ? unseal(config.reverseEncrypted) : "";
  } catch {
    reverseKey = "";
  }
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
    hasReverseKey: !!reverseKey,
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
  if (b.newReverseKey) {
    const value = str(b.newReverseKey, 512);
    if (!/^service[.][a-zA-Z0-9._-]+$/.test(value))
      return { error: "کلید سرویس نشان باید با service. شروع شود" };
    next.reverseEncrypted = seal(value);
  } else if (previous?.reverseEncrypted && !b.removeReverseKey)
    next.reverseEncrypted = previous.reverseEncrypted;
  if (b.newToken) next.encrypted = seal(str(b.newToken, 4096));
  else if (previous?.encrypted) next.encrypted = previous.encrypted;
  save("settings", next, "admin");
  applySettings();
  return settings();
}
function audit(v) {
  if (v?.thread && v?.sender)
    return JSON.stringify({ id: v.id, thread: v.thread, at: v.at });
  if (!v?.encrypted && !v?.reverseEncrypted) return JSON.stringify(v);
  const { encrypted, reverseEncrypted, ...safe } = v;
  return JSON.stringify({ ...safe, token: "محفوظ" });
}
function collect(o, b) {
  if (prepaid(o)) return { deliveredAt: new Date().toISOString() };
  check(b.received === o.total);
  return { collectedAt: new Date().toISOString(), collectedAmount: o.total };
}

const version = "0.9.11";
save(
  "release",
  {
    id: version,
    notes: "اعلان تغییر نسخه در دموی باز و بررسی خودکار هماهنگی دمو با سایت",
  },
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
async function reverseAddress(pin, user, diagnostic = false) {
  const { lat, lng } = point(pin);
  const fallback = { message: "نشانی پیدا نشد. نقطه را تغییر دهید یا نشانی را بنویسید." };
  if (!reverseKey) return { message: diagnostic
    ? "کلید سرویس نشانی ذخیره نشده یا قابل خواندن نیست. کلید service. را دوباره ذخیره کنید."
    : "نشانی خودکار فعال نیست. نشانی را بنویسید." };
  if (!allow("reverse:" + user, 15, 60000) || !allow("reverse:all", 300, 60000))
    return { message: "تعداد درخواست‌ها زیاد است. کمی بعد دوباره امتحان کنید." };
  try {
    const url = new URL("https://api.neshan.org/v5/reverse");
    url.search = new URLSearchParams({ lat, lng });
    const response = await fetch(url.href, {
      headers: { "Api-Key": reverseKey },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (diagnostic && !response.ok) {
      const reason = [401,403].includes(response.status)
        ? "کلید، مجوز تبدیل مختصات به نشانی و IP خروجی سرور را بررسی کنید."
        : response.status === 429 ? "سهمیه یا محدودیت درخواست نشان را بررسی کنید."
        : "سرویس نشان درخواست آدرس را نپذیرفت.";
      return { message: "HTTP " + response.status + " • " + reason };
    }
    if ([401, 403].includes(response.status))
      return { message: "دسترسی سرویس نشانی نشان تأیید نشد. نشانی را بنویسید یا به پشتیبانی اطلاع دهید." };
    if (response.status === 429)
      return { message: "سرویس نشانی به سقف درخواست رسیده است. کمی بعد دوباره امتحان کنید." };
    if (!response.ok) return fallback;
    const data = await response.json();
    if (typeof data.formatted_address === "string" && data.formatted_address.trim())
      return { address: str(data.formatted_address, 400) };
    const text = value => typeof value === "string" ? value.trim() : "";
    const street = text(data.route_name) || text(data.route);
    if (!street || (data.status && data.status !== "OK"))
      return diagnostic ? { message: "پاسخ نشان دریافت شد، ولی نشانی یا نام خیابان در آن نبود." } : fallback;
    const parts = [data.city, data.neighbourhood || data.neighborhood, street].map(text).filter(Boolean);
    return { address: str([...new Set(parts)].join("، "), 400) };
  } catch (error) {
    if (!diagnostic) return fallback;
    if (error.name === "TimeoutError")
      return { message: "نشان در ۶ ثانیه پاسخ نداد. ارتباط سرور با نشان را بررسی کنید." };
    if (error instanceof SyntaxError)
      return { message: "پاسخ دریافتی از نشان ساختار معتبر ندارد." };
    const code = error.cause?.code;
    return { message: "اتصال سرور به نشان برقرار نشد." +
      (/^[A-Z_0-9]{2,40}$/.test(code || "") ? " (" + code + ")" : "") };
  }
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
    serving(s.city || "سقز") &&
    s.approved !== false &&
    s.items.length > 0 &&
    (s.mode !== "fixed" || !s.expires || Date.parse(s.expires) > Date.now())
  );
}
const tehranClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tehran", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
function validateWeek(week) {
  check(Array.isArray(week) && week.length === 7);
  return week.map(day => {
    if (day === null || day === "closed" || day === "all") return day;
    const start = hours(day?.start), end = hours(day?.end);
    check(start && end && start !== end);
    return { start, end };
  });
}
// Saturday is index 0. A closed day also cancels the tail of the previous shift.
export function workingHours(shop, date = new Date(), includeWeek = false) {
  const {weekday, hour, minute} = Object.fromEntries(
    tehranClock.formatToParts(date).map(p => [p.type, p.value]),
  );
  const today = ["Sat","Sun","Mon","Tue","Wed","Thu","Fri"].indexOf(weekday);
  const time = hour + ":" + minute;
  const shift = i => shop.week?.[i] ?? shop;
  function intervals(i) {
    const day = shift(i);
    if (day === "closed") return [];
    if (day === "all" || !day.start || day.start === day.end) return [["00:00","24:00"]];
    const end = day.end < day.start ? "24:00" : day.end;
    const prev = shift((i + 6) % 7);
    if (prev.start > prev.end && prev.end > "00:00") {
      if (prev.end >= day.start) return [["00:00", prev.end > end ? prev.end : end]];
      return [["00:00", prev.end], [day.start, end]];
    }
    return [[day.start, end]];
  }
  const slots = intervals(today);
  return {
    today,
    open: !!shop.open && slots.some(([start,end]) => start <= time && time < end),
    start: slots[0]?.[0] || "",
    end: slots.at(-1)?.[1] || "",
    schedule: includeWeek ? Array.from({length:7}, (_, i) => intervals(i)) : undefined,
  };
}
function active(s) {
  return !!(listed(s) && s.open && workingHours(s).open);
}
const storeTypes = ["رستوران", "فست‌فود", "پیتزا", "کافه", "شیرینی و کیک", "بستنی و آبمیوه", "غذای خانگی", "ساندویچ", "نانوایی و صبحانه"];
function storeType(value, category) {
  if (value) {
    check(storeTypes.includes(value));
    return value;
  }
  const compact = text => String(text).replace(/[\s‌-]/g, "").replaceAll("ي","ی").replaceAll("ك","ک");
  return storeTypes.find(type => compact(type) === compact(category)) || "رستوران";
}
function menuItems(rows) {
  const variants = new Set();
  return rows.map(x => {
    const name = str(x.name), size = x.size ? str(x.size, 32) : "", combo = x.combo ? str(x.combo, 80) : "";
    if (size || combo) {
      const signature = JSON.stringify([name, size, combo]);
      check(!variants.has(signature));
      variants.add(signature);
    }
    return { name, size, combo, image: photo(x.image), sold: x.sold === true, price: amount(x.price) || str(null) };
  });
}
function priceList(s) {
  const off = s.until > Date.now() ? s.discount : 0;
  return s.items.map((x) => ({
    ...x,
    baseName: x.name,
    name: [x.name, x.size, x.combo].filter(Boolean).join(" • "),
    original: x.price,
    price: Math.max(1, Math.round((x.price * (100 - off)) / 100)),
  }));
}
const site = () =>
  get("site", "main") || {
    name: "سقز فود",
    color: "#a20720",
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
    platform: o.commission - (o.subsidy || 0),
    restaurant: o.total - driver - o.commission + (o.subsidy || 0),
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
      description: order ? "خرید سقز فود" : "شارژ کیف پول سقز فود",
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
            Date.now() - Date.parse(p.at) > 1800000 ||
            !active(current) ||
            !validOffer(order);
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

const features = () =>
  get("features", "main") || {
    booking: true,
    ads: true,
    club: false,
    coupons: false,
    sms: false,
    points: 0,
    invite: 0,
    birthday: 0,
  };
const types = ["میز", "تولد", "مراسم هفتگی"];
const day = 86400000;
function occasions(event) {
  const slots = [];
  for (let i = 0; i <= (event.repeat ? 11 : 0); i++) {
    const time = event.start + i * 7 * day;
    if (time > Date.now() && time < Date.now() + 366 * day) {
      const used = list("booking")
        .filter(
          (b) =>
            b.shop === event.shop &&
            b.time === time &&
            !["لغو", "رد"].includes(b.status),
        )
        .reduce((a, b) => a + b.count, 0);
      slots.push({ time, left: Math.max(0, event.capacity - used) });
    }
  }
  return slots;
}
function running(x) {
  return !x.disabled && x.start <= Date.now() && Date.now() < x.end;
}
function catalog() {
  const flags = features();
  const shops = new Map(
    list("shop")
      .filter(listed)
      .map((x) => [x.id, x]),
  );
  const events = flags.booking
    ? list("event")
        .filter((x) => shops.has(x.shop) && !x.disabled)
        .map((x) => ({ ...x, slots: occasions(x) }))
        .filter((x) => x.slots.length)
    : [];
  const ads = flags.ads
    ? list("ad")
        .filter((x) => running(x) && shops.has(x.shop))
        .map(({ id, shop, title, image, end, featured }) => ({
          id,
          shop,
          title,
          image,
          end,
          featured,
        }))
    : [];
  return {
    events,
    ads,
    club: flags.club,
    coupons: flags.coupons,
    sms: flags.sms,
  };
}
function bookingApi(path, b, user, admin, mine) {
  const own = (id) => admin || mine().some((s) => s.id === id);
  const flags = features();
  if (path === "/catalog") return catalog();
  if (path === "/eventSave") {
    const shop = get("shop", str(b.shop));
    check(
      shop &&
        own(shop.id) &&
        types.includes(b.type) &&
        amount(b.capacity, 1000) > 0,
    );
    check(
      amount(b.start, Number.MAX_SAFE_INTEGER) > Date.now() &&
        b.start < Date.now() + 366 * day,
    );
    const repeat = b.type === "مراسم هفتگی" || b.repeat === true;
    const event = {
      id: randomUUID(),
      shop: shop.id,
      type: b.type,
      title: str(b.title, 70),
      description: str(b.description, 600),
      price: amount(b.price),
      image: photo(b.image) || shop.image,
      start: b.start,
      repeat,
      capacity: b.capacity,
    };
    const times = new Set(occasions(event).map((x) => x.time));
    const conflict = list("event").find(
      (x) =>
        x.shop === shop.id &&
        !x.disabled &&
        occasions(x).some((t) => times.has(t.time)) &&
        x.capacity !== event.capacity,
    );
    if (conflict)
      return { error: "ظرفیت سانس‌های هم‌زمان در یک فروشگاه باید یکسان باشد." };
    save("event", event, admin ? "admin" : user);
    return event;
  }
  if (path === "/booking") {
    check(user && flags.booking);
    const x = get("event", str(b.id));
    check(
      x &&
        !x.disabled &&
        listed(get("shop", x.shop)) &&
        amount(b.count, 1000) > 0,
    );
    const slot = occasions(x).find((s) => s.time === b.time);
    if (!slot || slot.left < b.count)
      return { error: "ظرفیت کافی نیست. سانس دیگری انتخاب کنید." };
    if (
      list("booking").some(
        (y) =>
          y.phone === user &&
          y.time === b.time &&
          y.shop === x.shop &&
          !["لغو", "رد"].includes(y.status),
      )
    )
      return { error: "برای این سانس رزرو دارید." };
    const y = {
      id: randomUUID(),
      event: x.id,
      shop: x.shop,
      restaurant: get("shop", x.shop).name,
      title: x.title,
      phone: user,
      time: b.time,
      count: b.count,
      total: b.count * x.price,
      note: b.note ? str(b.note, 200) : "",
      status: "درخواست",
      at: Date.now(),
    };
    save("booking", y, user);
    return y;
  }
  if (path === "/reservations") {
    check(user || admin);
    if (b.mine) {
      check(user);
      return list("booking").filter((x) => x.phone === user);
    }
    return {
      events: list("event").filter((x) => own(x.shop)),
      bookings: list("booking").filter((x) => own(x.shop)),
    };
  }
  if (path === "/reservationStatus") {
    const y = get("booking", str(b.id));
    check(y);
    const staff = own(y.shop);
    check(
      staff || (user === y.phone && b.status === "لغو" && y.time > Date.now()),
    );
    check(
      { درخواست: ["تأیید", "رد", "لغو"], تأیید: ["لغو", "حضور"] }[
        y.status
      ]?.includes(b.status),
    );
    if (b.status === "حضور") check(Date.now() >= y.time);
    if (b.status === "تأیید") check(y.time > Date.now());
    save("booking", { ...y, status: b.status }, admin ? "admin" : user);
    return true;
  }
  if (path === "/disable") {
    check(["ad", "event", "coupon"].includes(b.kind));
    const x = get(b.kind, str(b.id));
    check(x && (admin || (b.kind === "event" && own(x.shop))));
    save(b.kind, { ...x, disabled: true }, admin ? "admin" : user);
    return true;
  }
  if (path === "/adSave") {
    check(
      admin &&
        get("shop", str(b.shop)) &&
        b.end > b.start &&
        b.end > Date.now(),
    );
    const ad = {
      id: randomUUID(),
      shop: b.shop,
      title: str(b.title, 70),
      image: photo(b.image) || get("shop", b.shop).image,
      start: amount(b.start, Number.MAX_SAFE_INTEGER),
      end: amount(b.end, Number.MAX_SAFE_INTEGER),
      cost: amount(b.cost),
      featured: b.featured === true,
    };
    save("ad", ad, "admin");
    return ad;
  }
  if (path === "/impression") {
    const ad = get("ad", str(b.id));
    check(ad && running(ad) && flags.ads);
    const field = b.click ? "clicks" : "views";
    db.prepare(
      "INSERT INTO counters VALUES(?,?,1) ON CONFLICT(id,field) DO UPDATE SET n=n+1",
    ).run(ad.id, field);
    return true;
  }
  if (path === "/campaigns") {
    check(admin);
    return {
      flags,
      ads: list("ad").map((x) => ({
        ...x,
        ...Object.fromEntries(
          db
            .prepare("SELECT field,n FROM counters WHERE id=?")
            .all(x.id)
            .map((r) => [r.field, r.n]),
        ),
        orders: list("order").filter(
          (o) => o.ad === x.id && o.status === "تحویل",
        ).length,
      })),
      coupons: list("coupon"),
    };
  }
  if (path === "/features") {
    check(admin);
    const next = { id: "main" };
    for (const f of ["booking", "ads", "club", "coupons", "sms"])
      next[f] = b[f] === true;
    for (const f of ["points", "invite", "birthday"])
      next[f] = amount(b[f], 1000000);
    for (const f of ["welcome", "status", "cart", "bulk"])
      next[f] = b[f] ? str(b[f]) : "";
    save("features", next, "admin");
    return true;
  }
}
db.exec(
  "CREATE TABLE IF NOT EXISTS counters(id TEXT,field TEXT,n INTEGER,PRIMARY KEY(id,field))",
);
function clubAccount(phone) {
  let x = get("club", phone);
  if (!x) {
    x = {
      id: phone,
      code: randomUUID().replaceAll("-", "").slice(0, 12),
      consent: false,
    };
    save("club", x, phone);
  }
  const orders = list("order"),
    done = orders.filter((o) => o.phone === phone && o.status === "تحویل");
  const points = done.reduce((a, o) => a + (o.points || 0), 0);
  const gifts = list("gift")
    .filter((g) => g.phone === phone)
    .reduce((a, g) => a + g.amount, 0);
  const used = orders
    .filter((o) => o.phone === phone && o.status !== "لغو")
    .reduce((a, o) => a + (o.credit || 0), 0);
  return {
    ...x,
    points,
    balance: gifts + points * 100 - used,
    level:
      points >= 1000
        ? "VIP"
        : points >= 500
          ? "طلایی"
          : points >= 100
            ? "نقره‌ای"
            : "برنزی",
  };
}
function award(o) {
  if (
    o?.status !== "تحویل" ||
    !features().club ||
    list("order").some(
      (t) => t.id !== o.id && t.status === "تحویل" && t.phone === o.phone,
    )
  )
    return;
  const x = get("club", o.phone);
  if (x?.referrer && !get("gift", "invite-" + o.phone)) {
    const amount = features().invite;
    if (amount)
      for (const [prefix, phone] of [
        ["invite-", o.phone],
        ["friend-", x.referrer],
      ])
        save("gift", { id: prefix + o.phone, phone, amount }, "system");
  }
}
function shopExtras(input, previous = []) {
  if (input === undefined) return previous;
  check(Array.isArray(input) && input.length <= 30);
  const names = new Set();
  return input.map((x) => {
    const name = str(x?.name, 60);
    check(!names.has(name) && amount(x.limit, 30) > 0);
    names.add(name);
    const price = amount(x.price);
    const same = previous.find(
      (y) => y.id === x.id && y.name === name && y.price === price,
    );
    return { id: same?.id || randomUUID(), name, price, limit: x.limit };
  });
}
function orderExtras(shop, input = []) {
  check(Array.isArray(input) && input.length <= 30);
  const used = new Set();
  return input.map((x) => {
    const item = shop.extras?.find((y) => y.id === x?.id);
    check(item && !used.has(item.id) && amount(x.qty, item.limit) > 0);
    used.add(item.id);
    return { id: item.id, name: item.name, price: item.price, qty: x.qty };
  });
}
function offer(o) {
  const f = features();
  let discount = 0,
    credit = 0,
    subsidy = 0;
  if (o.coupon) {
    const c = get("coupon", o.coupon);
    const orders = list("order").filter((x) => x.status !== "لغو");
    if (
      !f.coupons ||
      !c ||
      !running(c) ||
      (c.shop && c.shop !== o.shopId) ||
      (c.zone && c.zone !== o.shipping.zone) ||
      o.subtotal < c.min ||
      (c.first && orders.some((x) => x.phone === o.phone)) ||
      orders.some((x) => x.coupon === c.id && x.phone === o.phone) ||
      orders.filter((x) => x.coupon === c.id).length >= c.limit
    )
      return null;
    discount =
      c.kind === "delivery"
        ? o.shipping.fee
        : Math.min(
            o.subtotal,
            c.kind === "percent"
              ? Math.floor((o.subtotal * c.value) / 100)
              : c.value,
          );
    if (!discount) return null;
    subsidy = Math.round((discount * c.share) / 100);
  }
  if (o.useCredit) {
    if (!f.club) return null;
    credit = Math.min(
      clubAccount(o.phone).balance,
      o.subtotal + (o.extraTotal || 0) + o.shipping.fee - discount - 1,
    );
    if (credit <= 0) return null;
    subsidy += credit;
  }
  const total =
    o.subtotal + (o.extraTotal || 0) + o.shipping.fee - discount - credit;
  if (total < 1 || o.subtotal - o.commission < discount + credit - subsidy)
    return null;
  return { total, discount, credit, subsidy };
}
function validOffer(o) {
  if (!o.coupon && !o.useCredit) return true;
  const now = offer(o);
  return now && now.total === o.total && now.subsidy === o.subsidy;
}
// Birth dates are civil ISO dates in storage. Compare the Persian month and day.
const birthdayFormat = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  timeZone: "Asia/Tehran", month: "numeric", day: "numeric",
});
function persianBirthday(iso) {
  return birthdayFormat.format(new Date(iso + "T12:00:00Z"));
}
function clubApi(path, b, user, admin) {
  const f = features();
  if (path === "/couponSave") {
    check(
      admin &&
        ["fixed", "delivery", "percent"].includes(b.kind) &&
        amount(b.limit) > 0 &&
        b.end > Date.now(),
    );
    const id = str(b.code, 30).toUpperCase();
    check(!get("coupon", id) && /^[A-Z0-9_-]+$/.test(id));
    save(
      "coupon",
      {
        id,
        kind: b.kind,
        min: amount(b.min),
        value: amount(b.value, b.kind === "percent" ? 100 : 1e9),
        share: amount(b.share, 100),
        first: !!b.first,
        start: Date.now(),
        end: amount(b.end, Number.MAX_SAFE_INTEGER),
        shop: b.shop ? str(b.shop) : "",
        zone: b.zone ? str(b.zone) : "",
        limit: b.limit,
      },
      "admin",
    );
    return true;
  }
  if (path === "/club") {
    check(user);
    const { referrer, ...rest } = clubAccount(user);
    return { ...rest, referred: !!referrer };
  }
  if (path === "/clubSave") {
    check(user);
    const x = get("club", user) || {
      id: user,
      code: randomUUID().replaceAll("-", "").slice(0, 12),
    };
    if (b.ref && !x.referrer) {
      const owner = list("club").find((t) => t.code === b.ref);
      check(
        f.club &&
          owner &&
          owner.id !== user &&
          owner.referrer !== user &&
          !list("order").some((o) => o.phone === user && o.status !== "لغو") &&
          !list("transaction").some((p) => p.phone === user && p.order),
      );
      x.referrer = owner.id;
    }
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tehran" });
    if (!x.birth && b.birth) {
      check(
        /^\d{4}-\d\d-\d\d$/.test(b.birth) && b.birth <= today &&
          Number.isFinite(Date.parse(b.birth)) &&
          new Date(b.birth).toISOString().slice(0, 10) === b.birth,
      );
      x.birth = b.birth;
    }
    const welcome = !x.consent && b.consent && !x.welcomed;
    if (welcome) x.welcomed = true;
    x.consent = !!b.consent;
    save("club", x, user);
    if (welcome) void notifyCustomer(user, "welcome", site().name);
    if (
      f.club &&
      x.birth &&
      f.birthday &&
      persianBirthday(x.birth) === persianBirthday(today)
    ) {
      const id = today.slice(0, 4) + "-" + user;
      if (!get("gift", id))
        save("gift", { id, phone: user, amount: f.birthday }, "system");
    }
    return true;
  }
  if (path === "/gift") {
    check(admin && get("member", str(b.phone)) && amount(b.amount) > 0);
    save(
      "gift",
      { id: randomUUID(), phone: b.phone, amount: b.amount },
      "admin",
    );
    return true;
  }
}
let restoreGeneration = 0;
async function notifyCustomer(phone, kind, value) {
  const generation = restoreGeneration;
  const f = features(),
    pattern = f[kind];
  if (
    !f.sms ||
    !pattern ||
    get("member", phone)?.blocked ||
    !process.env.FARAZ_TOKEN ||
    !process.env.FARAZ_FROM
  )
    return false;
  if (kind !== "status" && !get("club", phone)?.consent) return false;
  let ok = false;
  try {
    const r = await fetch("https://edge.ippanel.com/v1/api/send", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(9000),
      headers: {
        Authorization: process.env.FARAZ_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sending_type: "pattern",
        from_number: process.env.FARAZ_FROM,
        code: pattern,
        recipients: ["+98" + phone.slice(1)],
        params: { [process.env.FARAZ_PARAM || "code"]: value },
      }),
    });
    ok = r.ok && (await r.json()).meta?.status === true;
  } catch {}
  if (generation !== restoreGeneration) return false;
  save(
    "notice",
    { id: randomUUID(), phone, kind, ok, at: Date.now() },
    "system",
  );
  return ok;
}
const baskets = new Map();
setInterval(() => {
  for (const [phone, x] of baskets)
    if (Date.now() - x.at > 1800000) {
      baskets.delete(phone);
      void notifyCustomer(phone, "cart", x.shop);
    }
}, 60000).unref();

db.exec(`CREATE TABLE IF NOT EXISTS inbox(seq INTEGER PRIMARY KEY,recipient TEXT NOT NULL,body TEXT NOT NULL,thread TEXT,created INTEGER NOT NULL,seen INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS recipient_idx ON inbox(recipient,seq);
CREATE INDEX IF NOT EXISTS messages_idx ON records(json_extract(data,'$.thread')) WHERE kind='message';`);
function alertUser(recipient, body, thread = null) {
  if (recipient)
    db.prepare(
      "INSERT INTO inbox(recipient,body,thread,created) VALUES(?,?,?,?)",
    ).run(recipient, body, thread, Date.now());
}
function alerts(kind, x, old) {
  if (kind === "order") {
    if (old?.status !== x.status) {
      alertUser(x.phone, x.shop + " • سفارش " + x.status);
      alertUser(
        get("shop", x.shopId)?.owner || "admin",
        x.shop + " • سفارش " + x.status,
      );
      if (x.courier === "platform" && x.status === "تأیید")
        alertUser("admin", "نیاز به پیک • " + x.shop);
      if (x.driver) alertUser(x.driver, x.shop + " • سفارش " + x.status);
    }
    if (x.driver !== old?.driver) {
      alertUser(x.driver, "سفارش جدید برای ارسال • " + x.shop);
      alertUser(old?.driver, "تغییر پیک سفارش • " + x.shop);
    }
  }
  if (kind === "booking") {
    alertUser(x.phone, x.restaurant + " • رزرو " + x.title + " • " + x.status);
    alertUser(
      get("shop", x.shop)?.owner || "admin",
      "رزرو " + x.title + " • " + x.status,
    );
  }
  if (kind === "withdrawal") alertUser(x.phone, "برداشت • " + x.state);
  if (kind === "charge") alertUser(x.phone, "شارژ کیف پول تأیید شد");
  if (kind === "driver" && old?.approved !== x.approved)
    alertUser(x.id, x.approved ? "حساب پیک تأیید شد" : "حساب پیک فعال نیست");
  if (kind === "shop" && x.owner && old?.approved !== x.approved)
    alertUser(
      x.owner,
      x.name + (x.approved ? " تأیید شد" : " در انتظار تأیید"),
    );
}
function cityConfig(name) {
  return (
    get("region", name) || {
      id: name,
      paused: false,
      center: name === "سقز" ? { lat: 36.249, lng: 46.273 } : null,
      neighborhoods: [],
    }
  );
}
function serving(name) {
  return site().cities.includes(name) && !cityConfig(name).paused;
}
function orderCity(o) {
  return o.city || get("shop", o.shopId)?.city || "سقز";
}
function connectApi(path, b, user, admin) {
  const actor = admin ? "admin" : user;
  if (path === "/regions") {
    check(admin);
    const stores = list("shop"),
      orders = list("order");
    return site().cities.map((c) => {
      const completed = orders.filter(
        (o) => orderCity(o) === c && o.status === "تحویل",
      );
      return {
        ...cityConfig(c),
        stores: stores.filter((x) => (x.city || "سقز") === c).length,
        orders: completed.length,
        sales: completed.reduce((sum, o) => sum + o.subtotal, 0),
      };
    });
  }
  if (path === "/regionSave") {
    check(admin);
    const name = str(b.name, 60),
      current = site();
    check(Array.isArray(b.neighborhoods) && b.neighborhoods.length <= 100);
    const region = {
      id: name,
      paused: b.paused === true,
      center: b.center ? point(b.center) : null,
      neighborhoods: [...new Set(b.neighborhoods.map((x) => str(x, 60)))],
    };
    if (!current.cities.includes(name)) {
      check(current.cities.length < 50);
      save(
        "site",
        { ...current, id: "main", cities: [...current.cities, name] },
        "admin",
      );
    }
    save("region", region, "admin");
    return true;
  }
  if (
    !["/inbox", "/seen", "/threads", "/thread", "/send", "/resolve"].includes(
      path,
    )
  )
    return;
  check(actor);
  if (path === "/inbox") {
    const count = db
      .prepare("SELECT COUNT(*) AS n FROM inbox WHERE recipient=? AND seen=0")
      .get(actor).n;
    return {
      count,
      items: b.countOnly
        ? []
        : db
            .prepare(
              "SELECT seq,body,thread,created,seen FROM inbox WHERE recipient=? ORDER BY seq DESC LIMIT 100",
            )
            .all(actor),
    };
  }
  if (path === "/seen") {
    db.prepare("UPDATE inbox SET seen=1 WHERE recipient=? AND seq<=?").run(
      actor,
      amount(b.seq, Number.MAX_SAFE_INTEGER),
    );
    return true;
  }
  const allowed = (t) => t && (actor === t.customer || actor === t.peer);
  if (path === "/threads")
    return list("thread")
      .filter(allowed)
      .sort((a, b) => b.updated - a.updated);
  let t = b.id ? get("thread", str(b.id)) : null;
  if (path === "/send" && !b.id) {
    if (b.order) {
      const o = get("order", str(b.order));
      check(o);
      const peer = get("shop", o.shopId)?.owner || "admin";
      check(o.phone === actor || actor === peer);
      t = get("thread", o.id) || {
        id: o.id,
        customer: o.phone,
        peer,
        order: o.id,
        title: o.shop + " • " + o.id.slice(0, 8),
        city: orderCity(o),
        state: "باز",
      };
    } else {
      check(user && !admin && site().cities.includes(b.city));
      t = {
        id: randomUUID(),
        customer: user,
        peer: "admin",
        title: str(b.title, 90),
        city: b.city,
        state: "باز",
      };
    }
  }
  check(allowed(t));
  if (path === "/thread") {
    const messages = db
      .prepare(
        "SELECT data FROM records WHERE kind='message' AND json_extract(data,'$.thread')=? ORDER BY rowid",
      )
      .all(t.id)
      .map((r) => JSON.parse(r.data));
    db.prepare("UPDATE inbox SET seen=1 WHERE recipient=? AND thread=?").run(
      actor,
      t.id,
    );
    return {
      thread: t,
      messages: messages.map((m) => ({
        id: m.id,
        body: m.body,
        at: m.at,
        mine: m.sender === actor,
        label:
          m.sender === t.customer ? "مشتری" : t.order ? "فروشگاه" : "پشتیبانی",
      })),
    };
  }
  const peer = actor === t.customer ? t.peer : t.customer;
  const now = Date.now();
  const message = path === "/send" ? str(b.body, 1500) : null;
  if (message) check(t.state !== "بسته");
  else check(!t.order && typeof b.closed === "boolean");
  db.exec("BEGIN IMMEDIATE");
  try {
    if (message)
      save(
        "message",
        {
          id: randomUUID(),
          thread: t.id,
          sender: actor,
          body: message,
          at: now,
        },
        actor,
      );
    const state = message
      ? actor === t.customer
        ? "منتظر پاسخ"
        : "پاسخ داده شد"
      : b.closed
        ? "بسته"
        : "باز";
    save("thread", { ...t, state, updated: now }, actor);
    alertUser(peer, (message ? "پیام جدید • " : state + " • ") + t.title, t.id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { id: t.id };
}

function api(path, b, ip) {
  check(b && typeof b === "object" && !Array.isArray(b));
  if (path === "/site")
    return { ...site(), storeTypes, regions: site().cities.map(cityConfig) };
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
  const user = inDemo ? demoPhone : identify(b.token);
  if (user && get("member", user)?.blocked && b.key !== key)
    return { error: "حساب غیرفعال است" };
  const mine = () => list("shop").filter((x) => user && x.owner === user);
  if (path === "/me") {
    check(user);
    if (b.since === orderRevision) return { unchanged: true };
    return {
      phone: user,
      orderRevision,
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
    check(user && !mine().length && serving(b.city || "سقز"));
    save(
      "shop",
      {
        owner: user,
        storeType: storeType(b.storeType),
        city: b.city || "سقز",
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
    const owned = mine();
    check(user && owned.length);
    if (b.since === orderRevision) return { unchanged: true };
    return {
      shops: owned,
      orderRevision,
      orders: list("order").filter((o) => owned.some((x) => x.id === o.shopId)),
    };
  }

  if (path === "/reverseAddress") {
    check(user);
    const shop = get("shop", str(b.shop));
    check(active(shop) && b.pin);
    return reverseAddress(b.pin, user);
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
        extras: s.extras || [],
        items: priceList(s),
        delivery: s.delivery,
        courier: s.courier || "restaurant",
        zones: s.zones,
        minutes: s.minutes,
        storeType: storeType(s.storeType, s.category),
        category: s.category,
        image: s.image,
        city: s.city || "سقز",
        ...workingHours(s, new Date(), true),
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
  if (path === "/buy" || path === "/estimate") {
    const payment = b.payment ?? "cash";
    check(
      prepaid({ payment }) || payment === "cash" || (pos && payment === "pos"),
    );
    const s = get("shop", str(b.shop));
    check(
      user &&
        user === b.phone &&
        active(s) &&
        (!b.city || b.city === (s.city || "سقز")) &&
        Array.isArray(b.qty) &&
        b.qty.length === s.items.length,
    );
    const items = priceList(s)
      .map((x, i) => ({ ...x, qty: amount(b.qty[i], 30) }))
      .filter((x) => x.qty);
    if (b.selectedNames !== undefined) {
      check(Array.isArray(b.selectedNames) && b.selectedNames.length === items.length &&
        items.every((x, i) => x.name === b.selectedNames[i]));
    }
    const shipping = quote(s, b.pin);
    check(shipping);
    const courier = s.courier ?? "restaurant";
    check((b.courier ?? "restaurant") === courier);
    const extras = orderExtras(s, b.extras);
    const subtotal = items.reduce((a, x) => a + x.price * x.qty, 0);
    check(
      items.every((x) => !x.sold) &&
        subtotal > 0 &&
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
      note: b.note == null || b.note === "" ? "" : str(b.note, 500),
      extras,
      extraTotal: extras.reduce((a, x) => a + x.qty * x.price, 0),
      city: s.city || "سقز",
      items,
      subtotal,
      courier,
      shipping,
      payment,
      total: b.total,
      commission,
      addressDetails: path === "/estimate" || b.addressDetails == null || b.addressDetails === "" ? "" : str(b.addressDetails, 300),
      address: path === "/estimate" ? "" : str(b.address, 400),
      phone: b.phone,
      status: "جدید",
    };
    order.coupon = b.coupon ? str(b.coupon, 30).toUpperCase() : "";
    order.useCredit = b.useCredit === true;
    const discount = offer(order);
    if (!discount)
      return { error: "تخفیف یا اعتبار برای این سفارش قابل استفاده نیست" };
    if (path === "/estimate") return discount;
    check(discount.total === b.total);
    Object.assign(order, discount);
    const ad = b.ad && typeof b.ad === "string" ? get("ad", b.ad) : null;
    if (features().ads && ad && ad.shop === s.id && running(ad))
      order.ad = ad.id;
    order.points = features().club
      ? Math.floor(
          Math.max(0, subtotal - order.discount - order.credit) / 100000,
        ) * features().points
      : 0;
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
  if (path === "/orderDemo") {
    check(admin && !inDemo);
    check(["enable", "disable", "status"].includes(b.action));
    return { access: demoAccess(b.action) };
  }
  if (path === "/systemUpdate" || path === "/updateStatus") {
    check(admin);
    const dir = process.env.UPDATE_DIR;
    if (!dir) return { state: "disabled" };
    const request = dir + "/queue/request";
    if (path === "/systemUpdate") {
      try {
        mkdirSync(request);
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
    }
    if (existsSync(request)) return { state: "running" };
    return {
      state: existsSync(dir + "/status")
        ? readFileSync(dir + "/status", "utf8").trim()
        : "idle",
    };
  }
  const connected = connectApi(path, b, user, admin);
  if (connected !== undefined) return connected;
  const booking = bookingApi(path, b, user, admin, mine);
  if (booking !== undefined) return booking;
  const loyalty = clubApi(path, b, user, admin);
  if (loyalty !== undefined) return loyalty;
  if (path === "/basket") {
    check(user);
    if (b.shop && get("club", user)?.consent)
      baskets.set(user, { at: Date.now(), shop: str(b.shop) });
    else baskets.delete(user);
    return true;
  }
  if (path === "/broadcast" && admin) {
    check(features().sms && features().bulk);
    const text = str(b.text, 150);
    return (async () => {
      const recipients = list("club").filter((x) => x.consent);
      let sent = 0;
      for (const x of recipients)
        if (await notifyCustomer(x.id, "bulk", text)) sent++;
      return { sent, total: recipients.length };
    })();
  }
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
    if (list("shop").some((s) => !cities.includes(s.city || "سقز")))
      return { error: "ابتدا فروشگاه‌های شهر حذف‌شده را منتقل کنید." };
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
  if (admin && path === "/checkNeshan")
    return reverseAddress({ lat: 36.249, lng: 46.273 }, "admin-check", true);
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
                  addressDetails: o.addressDetails,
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
  if (path === "/admin" && b.since === orderRevision)
    return { unchanged: true };
  if (path === "/admin")
    return {
      orderRevision,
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
    if (!admin && old?.approved && (old.city || "سقز") !== city)
      return { error: "تغییر شهر فروشگاه تأییدشده با مدیر است" };
    check(!!b.start === !!b.end);
    save(
      "shop",
      {
        owner: old?.owner || "",
        approved,
        city,
        week: b.week === undefined ? old?.week : validateWeek(b.week),
        start: hours(b.start),
        end: hours(b.end),
        discount: amount(b.discount ?? 0, 90),
        until: amount(b.until ?? 0, Number.MAX_SAFE_INTEGER),
        location: b.location ? point(b.location) : null,
        minutes: amount(b.minutes, 240),
        storeType: storeType(b.storeType || old?.storeType, b.category),
        category: str(b.category || b.storeType),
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
        rate: b.mode === "percent" ? amount(b.rate, 100) : 0,
        fee: b.mode === "fixed" ? amount(b.fee) : 0,
        freeUntil: old?.freeUntil || (approved ? d.toISOString() : null),
        extras: shopExtras(b.extras, old?.extras),
        items: menuItems(b.items),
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
import { dirname, join } from "node:path";
import { mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const backupDir = process.env.BACKUP_DIR || join(dirname(process.env.DB_PATH || "food.db"), "backups");
const backupKey = scryptSync(key, "saqqezfood:database:v1", 32);
const maxBackup = 128 * 1024 * 1024;
const backupName = /^(daily|manual|before)-\d{13}-[a-f0-9-]{36}\.sqb$/;
const tables = ["records", "media", "history", "inbox", "counters"];
let requests = 0, uploading = false;

function backups() {
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  return readdirSync(backupDir, { withFileTypes: true })
    .filter(x => x.isFile() && backupName.test(x.name))
    .map(({ name }) => ({
      name, time: Number(name.split("-")[1]), size: statSync(join(backupDir, name)).size,
    }))
    .sort((a, b) => b.time - a.time);
}

function temporaryDatabase(task) {
  const dir = mkdtempSync(join(tmpdir(), "saqqez-"));
  try {
    return task(join(dir, "snapshot.db"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function snapshot(kind) {
  const previous = backups();
  const file = kind + "-" + Date.now() + "-" + randomUUID() + ".sqb";
  const path = join(backupDir, file);
  temporaryDatabase(tmp => {
    db.prepare("VACUUM INTO ?").run(tmp);
    check(statSync(tmp).size <= maxBackup - 28);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", backupKey, iv);
    const data = Buffer.concat([iv, cipher.update(readFileSync(tmp)), cipher.final(), cipher.getAuthTag()]);
    try {
      writeFileSync(path + ".part", data, { mode: 0o600, flag: "wx", flush: true });
      renameSync(path + ".part", path);
    } finally {
      rmSync(path + ".part", { force: true });
    }
  });
  if (kind === "daily") {
    for (const old of previous.filter(x => x.name.startsWith("daily-")).slice(6))
      rmSync(join(backupDir, old.name));
  }
  return file;
}

function restoreBackup(data) {
  check(data.length > 28 && data.length <= maxBackup);
  if (requests !== 1 || verifying.size ||
      (process.env.UPDATE_DIR && existsSync(join(process.env.UPDATE_DIR, "queue/request"))))
    throw Error("busy");
  const decipher = createDecipheriv("aes-256-gcm", backupKey, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(-16));
  let bytes;
  try {
    bytes = Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]);
  } catch {
    throw Error("invalid");
  }
  return temporaryDatabase(tmp => {
    writeFileSync(tmp, bytes, { mode: 0o600 });
    const source = new DatabaseSync(tmp, { readOnly: true });
    try {
      check(source.prepare("PRAGMA integrity_check").get().integrity_check === "ok");
      const schema = "SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name";
      check(JSON.stringify(source.prepare(schema).all()) === JSON.stringify(db.prepare(schema).all()));
    } finally {
      source.close();
    }
    const safety = snapshot("before");
    db.prepare("ATTACH DATABASE ? AS saved").run(tmp);
    try {
      db.exec("BEGIN IMMEDIATE");
      // Temporarily lift only the history deletion guard inside this transaction.
      const trigger = db.prepare("SELECT sql FROM main.sqlite_schema WHERE type='trigger' AND name='permanent'").get();
      db.exec("DROP TRIGGER main.permanent");
      for (const table of tables) {
        db.exec("DELETE FROM main." + table + "; INSERT INTO main." + table +
          " SELECT * FROM saved." + table + " ORDER BY rowid");
      }
      // A restore must not reactivate an old private demo link.
      db.exec("DELETE FROM records WHERE kind='settings' AND id='orderDemo'");
      db.exec(trigger.sql);
      db.exec("COMMIT");
    } catch (e) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw e;
    } finally {
      db.exec("DETACH DATABASE saved");
    }
    restoreGeneration++;
    clearSessions();
    locations.clear();
    baskets.clear();
    orderRevision = randomUUID();
    applySettings();
    return { safety };
  });
}

function dailyBackup() {
  try {
    const latest = backups().find(x => x.name.startsWith("daily-"));
    if (!latest || Date.now() - latest.time >= 86400000) snapshot("daily");
  } catch (e) {
    console.error("Daily backup failed", e.message);
  }
}
if (!inDemo && process.env.DB_PATH !== ":memory:") {
  dailyBackup();
  setInterval(dailyBackup, 3600000).unref();
}

async function backupRequest(req, res) {
  const supplied = Buffer.from(req.headers["x-backup-key"] || "");
  const expected = Buffer.from(encodeURIComponent(key));
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    res.statusCode = 403;
    return res.end("null");
  }
  const action = req.url;
  if (action === "/backup/list") return res.end(JSON.stringify(backups()));
  if (action === "/backup/create") return res.end(JSON.stringify({ name: snapshot("manual") }));
  check(["/backup/download", "/backup/restore", "/backup/upload"].includes(action));
  const name = req.headers["x-backup-name"];
  if (action !== "/backup/upload") check(backups().some(x => x.name === name));
  if (action === "/backup/download") {
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", 'attachment; filename="' + name + '"');
    return res.end(readFileSync(join(backupDir, name)));
  }
  check(req.headers["x-confirm-restore"] === "restore" && !uploading);
  if (action === "/backup/restore")
    return res.end(JSON.stringify(restoreBackup(readFileSync(join(backupDir, name)))));
  uploading = true;
  try {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      check(size <= maxBackup);
      chunks.push(chunk);
    }
    res.end(JSON.stringify(restoreBackup(Buffer.concat(chunks))));
  } finally {
    uploading = false;
  }
}

// The demo runs this same release in a worker with its own SQLite file, identity
// and environment. Only the main server owns the map credentials and HTTP port.
const demoPhone = "09000000000";
const demoPaths = new Set([
  "/site", "/catalog", "/me", "/profile", "/menu", "/vendor", "/shop",
  "/status", "/quote", "/paymentOptions", "/estimate", "/buy", "/track",
  "/review", "/receipt", "/live", "/money", "/club", "/reservations",
  "/inbox", "/seen", "/threads", "/thread", "/send", "/resolve", "/basket",
]);
let demoWorker;
function demoAccess(action) {
  if (action === "enable" || action === "disable") {
    const encrypted = action === "enable" ? seal(randomUUID()) : "";
    save("settings", { id: "orderDemo", encrypted }, "admin");
  }
  const encrypted = get("settings", "orderDemo")?.encrypted;
  if (!encrypted) return "";
  try {
    return unseal(encrypted);
  } catch {
    return "";
  }
}

function startDemo() {
  const file = process.env.DB_PATH || "food.db";
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { orderDemo: true },
    env: {
      ADMIN_KEY: randomUUID(),
      DB_PATH: file === ":memory:" ? file : file + ".demo",
    },
  });
  worker.on("error", () => console.error("Demo worker failed"));
  worker.on("exit", () => {
    if (demoWorker === worker) demoWorker = undefined;
  });
  return worker;
}

async function demoRequest(path, body, access) {
  const expected = demoAccess();
  if (!access || !expected || access !== expected) return null;
  if (path === "/reverseAddress") {
    // Address lookup does not depend on the delivery quote or worker latency.
    return reverseAddress(body.pin, "demo");
  }
  if (!demoPaths.has(path)) return { error: "این امکان در دموی سفارش فعال نیست." };
  if (["/buy", "/estimate"].includes(path) && (body.payment ?? "cash") !== "cash")
    return { error: "در دمو فقط پرداخت نقدی آزمایشی فعال است." };
  demoWorker ??= startDemo();
  const worker = demoWorker;
  const { port1, port2 } = new MessageChannel();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      port1.close();
      reject(Error("busy"));
    }, 10000);
    port1.once("message", ({ result, error }) => {
      clearTimeout(timer);
      port1.close();
      if (error) reject(Error(error));
      else resolve(result);
    });
    worker.postMessage({ path, body, port: port2 }, [port2]);
  });
}

function runDemo() {
  if (!get("member", demoPhone))
    save("member", { id: demoPhone, blocked: false }, "demo");
  if (!list("shop").length) {
    api("/shop", {
      key, name: "فست فود باران (آزمایشی)", storeType: "فست‌فود", category: "پیتزا",
      approved: true, open: true, minutes: 20, delivery: 15000,
      mode: "percent", rate: 8, fee: 90,
      items: [
        { name: "پیتزا مخصوص", price: 180000 },
        { name: "پیتزا پپرونی", price: 210000 },
        { name: "پیتزا مرغ و قارچ", price: 195000 },
        { name: "چیزبرگر", price: 120000 },
        { name: "همبرگر مخصوص", price: 150000 },
        { name: "ساندویچ مرغ", price: 110000 },
        { name: "سیب زمینی", price: 70000 },
        { name: "نوشابه", price: 25000 },
      ],
    });
    save("shop", { ...list("shop")[0], owner: demoPhone }, "demo");
  }
  parentPort.on("message", async ({ path, body, port }) => {
    try {
      const result = await api(path, { ...body, key: "", token: "" }, "demo");
      port.postMessage({ result });
    } catch (e) {
      port.postMessage({ error: e.message === "invalid" ? "invalid" : "busy" });
    } finally {
      port.close();
    }
  });
}

const template = readFileSync("index.html", "utf8");
function page() {
  const mapKey = process.env.NESHAN_WEB_KEY || "";
  return template
    .replace("__VERSION__", version)
    .replace(
      "__NESHAN_WEB_KEY__",
      /^web[.][a-zA-Z0-9._-]+$/.test(mapKey) ? mapKey : "",
    );
}
export const server = http
  .createServer(async (req, res) => {
    try {
      requests++;
      await handleRequest(req, res);
    } finally {
      requests--;
    }
  });
if (inDemo) runDemo();
else {
  server.on("close", () => demoWorker?.terminate());
  server.listen(Number(process.env.PORT || 3000));
}

async function handleRequest(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; connect-src 'self' https://*.neshan.org https://*.neshan.ir; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  );
  if (req.method === "GET") {
    if (req.url === "/version") {
      res.setHeader("Content-Type", "text/plain");
      return res.end(version);
    }
    const files = new Map([
      ["/sw.js", "application/javascript"],
      ["/design/live.js", "application/javascript"],
      ["/design/app.webmanifest", "application/manifest+json"],
      ["/design/saqqez-logo.png", "image/png"],
        ["/design/kebab.webp", "image/webp"],
      ["/design/icon192.png", "image/png"],
      ["/design/icon512.png", "image/png"],
    ]);
    if (files.has(req.url)) {
      res.setHeader("Content-Type", files.get(req.url));
      return res.end(
        readFileSync(
          req.url === "/sw.js" ? "design/sw.js" : req.url.slice(1),
        ),
      );
    }
  }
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
    [
      "/design/font.woff2",
      "/design/theme.css",
      "/design/calendar.js",
      "/design/ui.js",
      "/design/events.js",
      "/design/connect.js",
    ].includes(req.url)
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
    (req.url === "/" || req.url === "/demo/" ||
      req.url.startsWith("/?invite=") ||
      req.url.startsWith("/?payment="))
  ) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(page());
  }
  res.setHeader("Content-Type", "application/json");
  try {
    if (req.method === "POST" && req.url.startsWith("/backup/"))
      return await backupRequest(req, res);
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
    const body = JSON.parse(raw);
    const result = req.url.startsWith("/demo/")
      ? await demoRequest(req.url.slice(5), body, req.headers["x-demo-access"])
      : await api(req.url, body, req.socket.remoteAddress);
    if (result === null) res.statusCode = 403;
    res.end(JSON.stringify(result));
  } catch (e) {
    res.statusCode =
      e.message === "busy" ? 409 :
      e.message === "invalid" || e instanceof SyntaxError ? 400 : 500;
    res.end("null");
  }
}
