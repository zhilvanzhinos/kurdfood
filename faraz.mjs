import { randomInt, randomUUID } from "node:crypto";
const pending = new Map(),
  sessions = new Map(),
  limits = new Map();
setInterval(() => {
  for (const m of [pending, sessions, limits])
    for (const [k, v] of m) if (v.until < Date.now()) m.delete(k);
}, 60000).unref();
export function allow(k, max, ms) {
  let x = limits.get(k);
  if (!x || x.until <= Date.now())
    limits.set(k, (x = { until: Date.now() + ms, count: 0 }));
  return ++x.count <= max;
}
export function identify(token) {
  const x = sessions.get(token);
  return x?.until > Date.now() ? x.phone : null;
}
export async function auth(path, { phone, code, token }, ip, deliveryId) {
  if (path === "/logout") return sessions.delete(token);
  if (typeof phone !== "string" || !/^09\d{9}$/.test(phone)) return null;
  if (path === "/verify") {
    const x = pending.get(phone);
    if (!x || x.until <= Date.now() || ++x.tries > 5 || x.code !== code)
      return null;
    pending.delete(phone);
    const token = randomUUID();
    sessions.set(token, { phone, until: Date.now() + 86400000 });
    return { token, phone };
  }
  const scope = deliveryId ? "delivery:" + deliveryId : phone;
  const {
    FARAZ_TOKEN,
    FARAZ_FROM,
    FARAZ_PATTERN: loginPattern,
    FARAZ_DELIVERY_PATTERN,
    FARAZ_PARAM = "code",
  } = process.env;
  const FARAZ_PATTERN = deliveryId ? FARAZ_DELIVERY_PATTERN : loginPattern;
  if (deliveryId && FARAZ_PATTERN === loginPattern)
    return { error: "پترن مستقل تحویل فراز را تنظیم کنید" };
  if (!FARAZ_TOKEN || !FARAZ_FROM || !FARAZ_PATTERN)
    return { error: "تنظیمات فراز اس‌ام‌اس کامل نیست" };
  if (
    !allow(ip, 30, 600000) ||
    !allow(scope, 1, 60000) ||
    !allow("hour" + phone, 5, 3600000) ||
    !allow("all", 300, 3600000)
  )
    return { error: "محدودیت ارسال، بعداً دوباره تلاش کنید" };
  const otp = String(randomInt(100000, 1000000));
  try {
    const r = await fetch("https://edge.ippanel.com/v1/api/send", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(9000),
      headers: {
        Authorization: FARAZ_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sending_type: "pattern",
        from_number: FARAZ_FROM,
        code: FARAZ_PATTERN,
        recipients: ["+98" + phone.slice(1)],
        params: { [FARAZ_PARAM]: otp },
      }),
    });
    if (r.ok && (await r.json()).meta?.status === true) {
      pending.set(scope, { code: otp, until: Date.now() + 120000, tries: 0 });
      return { sent: true };
    }
  } catch {}
  return { error: "ارسال پیامک فراز انجام نشد" };
}

export function verifyDelivery(id, code) {
  const k = "delivery:" + id,
    x = pending.get(k);
  if (!x || x.until <= Date.now() || ++x.tries > 5 || x.code !== code)
    return false;
  pending.delete(k);
  return true;
}

export function clearSessions() {
  pending.clear();
  sessions.clear();
}
