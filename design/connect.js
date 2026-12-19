let chatTimer,
  regionList = [],
  messageEpoch = 0;
function region(name = city) {
  return siteInfo?.regions?.find((r) => r.id === name);
}
function mapCenter(id) {
  const name =
    id === "areas"
      ? el("shop")?.elements.city.value
      : id === "destination"
        ? s?.city
        : city;
  const p =
    region(name)?.center ||
    shops.find((x) => x.city === name && x.location)?.location;
  return p
    ? [p.lat, p.lng]
    : name === "سقز"
      ? [36.249, 46.273]
      : [32.42, 53.68];
}
async function regions() {
  const panel = el("panel");
  const list = await api("regions", { key });
  if (!panel?.isConnected) return;
  regionList = list;
  el("panel").innerHTML =
    '<section><div class="row"><h2>مدیریت شهرها</h2><button class="on" onclick="regionForm()">افزودن شهر</button></div><p>آمار بر اساس سفارش‌های تحویل‌شده است. فروش شامل کرایه نیست.</p></section><div class="regionGrid">' +
    regionList
      .map(
        (r, i) =>
          '<article><div class="row"><h2>' +
          esc(r.id) +
          "</h2><b>" +
          (r.paused ? "توقف پذیرش" : "فعال") +
          "</b></div><p>" +
          money(r.stores) +
          " فروشگاه · " +
          money(r.orders) +
          " تحویل</p><h3>" +
          money(r.sales) +
          " تومان</h3><small>" +
          esc(r.neighborhoods.join("، ") || "محله ثبت نشده") +
          '</small><hr><button onclick="regionForm(' +
          i +
          ')">ویرایش شهر</button></article>',
      )
      .join("") +
    '</div><div id="regionEdit"></div>';
}
function regionForm(i) {
  const r = regionList[i];
  el("regionEdit").innerHTML =
    '<form id="regionForm"><h2>' +
    (r ? "ویرایش شهر" : "شهر جدید") +
    "</h2>" +
    field(
      "name",
      "نام شهر",
      "text",
      r?.id || "",
      r ? "readonly" : 'required maxlength="60"',
    ) +
    '<div class="pair">' +
    field(
      "lat",
      "عرض جغرافیایی مرکز",
      "number",
      r?.center?.lat ?? "",
      'step="any" min="-90" max="90"',
    ) +
    field(
      "lng",
      "طول جغرافیایی مرکز",
      "number",
      r?.center?.lng ?? "",
      'step="any" min="-180" max="180"',
    ) +
    '</div><label>محله‌ها، هر خط یک نام<textarea name="areas">' +
    esc(r?.neighborhoods.join("\n") || "") +
    "</textarea></label><small>محله‌ها برای پیشنهاد نشانی هستند. محدوده و کرایه را در هر فروشگاه تنظیم کنید.</small>" +
    box("paused", "توقف سفارش و رزرو جدید در شهر", r?.paused) +
    '<button class="on">ذخیره شهر</button></form>';
  const f = el("regionForm");
  f.scrollIntoView();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = values(f);
    if (!!b.lat !== !!b.lng) return alert("هر دو مختصات را وارد کنید");
    await api("regionSave", {
      key,
      name: b.name,
      center: b.lat ? { lat: +b.lat, lng: +b.lng } : null,
      paused: !!b.paused,
      neighborhoods: b.areas
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    });
    siteInfo = await api("site");
    brand();
    await regions();
    el("panel").scrollIntoView();
  };
}
function messageView() {
  stopViews();
  clearInterval(timer);
  window.scrollTo(0, 0);
  const target = el("panel") || app;
  if (target !== app) {
    const workspace = app.querySelector(".workspace");
    workspace.dataset.page = "messages";
    el("subpages").replaceChildren();
    for (const b of workspace.querySelectorAll(".tools button")) {
      if (b.dataset.page === "messages") b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
  }
  target.innerHTML =
    '<section class="mail"><div class="row"><button id="backOffice">بازگشت</button><button onclick="inbox()">اعلان‌ها</button><button onclick="threads()">پیام‌ها و تیکت‌ها</button></div><hr><div id="mailBody"></div></section>';
  el("backOffice").onclick = () =>
    key ? admin() : vendor ? admin(true) : account();
  return el("mailBody");
}
async function countInbox() {
  const target = el("notify"),
    identity = key || token;
  if (!identity) {
    target.hidden = true;
    return;
  }
  try {
    const r = await api("inbox", { key, countOnly: true });
    if (identity !== (key || token)) return;
    target.hidden = false;
    target.textContent =
      "اعلان‌ها" + (r.count ? " (" + money(r.count) + ")" : "");
  } catch {
    target.hidden = true;
  }
}
setInterval(() => {
  if (!document.hidden) countInbox();
}, 12000);
window.addEventListener("load", countInbox);
async function inbox() {
  if (!key && !token) return account();
  const root = messageView();
  const { items, count } = await api("inbox", { key });
  if (!root.isConnected) return;
  root.innerHTML =
    '<div class="row"><h2>اعلان‌های من</h2>' +
    (count ? '<button id="seen">خواندن همه</button>' : "") +
    "</div>" +
    (items
      .map(
        (x) =>
          '<article class="' +
          (x.seen ? "" : "unread") +
          '"><small>' +
          when(x.created) +
          "</small><h3>" +
          esc(x.body) +
          "</h3>" +
          (x.thread
            ? '<button data-id="' +
              x.thread +
              '" onclick="conversation(this.dataset.id)">مشاهده پیام</button>'
            : "") +
          "</article>",
      )
      .join("") || "<p>هنوز اعلانی ندارید.</p>");
  if (el("seen"))
    el("seen").onclick = async () => {
      await api("seen", { key, seq: items[0].seq });
      countInbox();
      inbox();
    };
}
async function threads() {
  if (!key && !token) return account();
  const root = messageView(),
    rows = await api("threads", { key });
  if (!root.isConnected) return;
  root.innerHTML =
    '<div class="row"><h2>پیام‌ها و پشتیبانی</h2>' +
    (!key
      ? '<button class="on" onclick="conversation()">تیکت جدید</button>'
      : "") +
    '</div><select id="filter"><option value="">همه</option><option value="ticket">تیکت پشتیبانی</option><option value="chat">گفت‌وگوی سفارش</option><option value="active">بسته نشده</option></select><div id="mailRows"></div>';
  function draw() {
    const filter = el("filter").value;
    el("mailRows").innerHTML =
      rows
        .filter(
          (t) =>
            !filter ||
            (filter === "ticket"
              ? !t.order
              : filter === "chat"
                ? t.order
                : t.state !== "بسته"),
        )
        .map(
          (t) =>
            '<article class="row"><div><small>' +
            esc(t.city) +
            " · " +
            (t.order ? "سفارش" : "تیکت") +
            " · " +
            when(t.updated) +
            "</small><h3>" +
            esc(t.title) +
            "</h3>" +
            esc(t.state) +
            '</div><button data-id="' +
            t.id +
            '" onclick="conversation(this.dataset.id)">مشاهده</button></article>',
        )
        .join("") || "<p>گفت‌وگویی در این بخش ندارید.</p>";
  }
  el("filter").onchange = draw;
  draw();
}
async function orderChat(id) {
  const rows = await api("threads", { key });
  return conversation(rows.find((t) => t.order === id)?.id, id);
}
async function conversation(id, order) {
  const root = messageView(),
    epoch = messageEpoch;
  root.innerHTML =
    '<div id="topic"></div><div id="log" role="log"></div><form id="reply">' +
    (!id && !order
      ? field("title", "موضوع تیکت", "text", "", "required maxlength=90")
      : "") +
    '<label>پیام<textarea name="body" required maxlength="1500" placeholder="پیامتان را بنویسید"></textarea></label><button class="on">ارسال پیام</button></form>';
  const form = el("reply"),
    log = el("log"),
    topic = el("topic");
  let last = "",
    busy = false;
  async function poll() {
    if (!root.isConnected || epoch !== messageEpoch) return;
    if (busy || document.hidden) return;
    busy = true;
    try {
      const { thread: t, messages } = await api("thread", { key, id });
      if (!root.isConnected || epoch !== messageEpoch) return;
      const marker = messages.length + t.state;
      if (last === marker) return;
      last = marker;
      topic.innerHTML =
        "<h2>" +
        esc(t.title) +
        "</h2><small>" +
        esc(t.city) +
        " · " +
        t.state +
        "</small>" +
        (!t.order
          ? '<button id="resolve">' +
            (t.state === "بسته" ? "بازگشایی" : "بستن تیکت") +
            "</button>"
          : "");
      if (el("resolve"))
        el("resolve").onclick = async () => {
          await api("resolve", { id, key, closed: t.state !== "بسته" });
          await poll();
        };
      form.hidden = t.state === "بسته";
      log.innerHTML = messages
        .map(
          (m) =>
            '<div class="bubble ' +
            (m.mine ? "mine" : "") +
            '"><small>' +
            (m.mine ? "شما" : m.label) +
            " · " +
            when(m.at) +
            "</small><div>" +
            esc(m.body) +
            "</div></div>",
        )
        .join("");
      log.scrollTop = log.scrollHeight;
      countInbox();
    } catch (err) {
      if (root.isConnected) {
        clearInterval(chatTimer);
        topic.textContent = err.message;
      }
    } finally {
      busy = false;
    }
  }
  if (id) {
    await poll();
    if (root.isConnected) chatTimer = setInterval(poll, 5000);
  } else
    topic.textContent = order
      ? "گفت‌وگو درباره سفارش " + order.slice(0, 8)
      : "تیکت جدید · " + city;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const send = form.querySelector("button");
    send.disabled = true;
    try {
      const r = await api("send", { key, id, order, city, ...values(form) });
      if (root.isConnected) conversation(r.id);
    } finally {
      send.disabled = false;
    }
  };
}
