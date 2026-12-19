let catalog = { events: [], ads: [] },
  clickedAd = "",
  promo = null,
  estimateId = 0;
const when = (t) =>
  new Date(t).toLocaleString("fa-IR", {
    timeZone: "Asia/Tehran",
    dateStyle: "medium",
    timeStyle: "short",
  });
const types = ["میز", "تولد", "مراسم هفتگی"];
const shopOptions = () =>
  data.shops
    .map((x) => '<option value="' + x.id + '">' + esc(x.name) + "</option>")
    .join("");
const box = (name, title, active = false) =>
  '<label><input type="checkbox" style="width:auto" name="' +
  name +
  '" ' +
  (active ? "checked" : "") +
  "> " +
  title +
  "</label>";
const field = (name, title, type = "text", value = "", extra = "") =>
  "<label>" +
  title +
  '<input name="' +
  name +
  '" type="' +
  type +
  '" value="' +
  esc(value) +
  '" ' +
  extra +
  "></label>";
const values = (f) => Object.fromEntries(new FormData(f));
const localEvents = () =>
  catalog.events.filter((e) =>
    shops.some((x) => x.city === city && x.id === e.shop),
  );
function specials() {
  const items = localEvents();
  if (!items.length) return;
  el("cats").insertAdjacentHTML(
    "beforebegin",
    '<div class="specials">' +
      types
        .map((t, i) =>
          items.some((x) => x.type === t)
            ? '<button onclick="browseEvents(' +
              i +
              ')"><span>' +
              ["🍽", "🎂", "🎉"][i] +
              "</span>" +
              ["رزرو میز", "پک‌های تولد", "مراسم هفتگی"][i] +
              " ←</button>"
            : "",
        )
        .join("") +
      "</div>",
  );
}
function browseEvents(i) {
  app.innerHTML =
    '<section><button onclick="home()">بازگشت</button><h2>' +
    ["رزرو میز", "پک‌های تولد", "مراسم هفتگی"][i] +
    " در " +
    esc(city) +
    '</h2><p>ساعت ایران • پرداخت در محل پس از تأیید رستوران</p></section><div id="grid">' +
    localEvents()
      .filter((x) => x.type === types[i])
      .map(
        (x) =>
          '<article class="card"><div class="cover">' +
          pic(x.image) +
          "</div><small>" +
          esc(shops.find((y) => y.id === x.shop)?.name) +
          "</small><h3>" +
          esc(x.title) +
          "</h3><p>" +
          esc(x.description) +
          "</p><b>" +
          money(x.price) +
          " تومان برای هر نفر</b><hr>" +
          when(x.slots[0].time) +
          '<br><button class="on" onclick="book(' +
          catalog.events.indexOf(x) +
          ')">انتخاب سانس</button></article>',
      )
      .join("") +
    "</div>";
  window.scrollTo(0, 0);
}
function book(i) {
  const x = catalog.events[i];
  if (!token) {
    sessionStorage.booking = x.id;
    return account();
  }
  app.innerHTML =
    '<form id="reserve"><button type="button" onclick="browseEvents(' +
    types.indexOf(x.type) +
    ')">بازگشت</button><h2>' +
    esc(x.title) +
    "</h2><p>" +
    esc(x.description) +
    '</p><label>سانس به وقت ایران<select name="time">' +
    x.slots
      .map(
        (t) =>
          '<option value="' +
          t.time +
          '" ' +
          (!t.left ? "disabled" : "") +
          ">" +
          when(t.time) +
          " · " +
          money(t.left) +
          " جای خالی</option>",
      )
      .join("") +
    "</select></label>" +
    field("count", "تعداد نفرات", "number", 1, 'required min="1"') +
    field("note", "توضیحات یا درخواست ویژه", "text", "", 'maxlength="200"') +
    '<p id="quote"></p><button id="submitBook" class="on">درخواست رزرو</button></form>';
  const f = el("reserve");
  f.oninput = () => {
    const t = x.slots.find((t) => t.time === +f.elements.time.value);
    f.elements.count.max = t?.left || 0;
    el("submitBook").disabled = !t?.left;
    el("quote").textContent =
      "مبلغ در محل " +
      money(x.price * +f.elements.count.value) +
      " تومان • رزرو نیازمند تأیید است";
  };
  f.oninput();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = values(f);
    await api("booking", {
      id: x.id,
      time: +b.time,
      count: +b.count,
      note: b.note,
    });
    reservations(true);
  };
}
async function reservations(personal = false) {
  const pagePanel = el("panel");
  const r = await api("reservations", { key, mine: personal });
  if (pagePanel && !pagePanel.isConnected) return;
  const target = personal ? app : el("panel");
  const orders = personal ? r : r.bookings;
  target.innerHTML =
    (personal
      ? '<button onclick="account()">حساب من</button>'
      : '<form id="eventForm"><h2>سانس جدید</h2><select name="shop">' +
        shopOptions() +
        '</select><select name="type">' +
        types.map((t) => "<option>" + t + "</option>").join("") +
        "</select>" +
        field("title", "عنوان", "text", "", "required") +
        field("description", "جزئیات پذیرایی و خدمات", "text", "", "required") +
        field(
          "start",
          "اولین سانس به وقت ایران",
          "datetime-local",
          "",
          "required",
        ) +
        box("repeat", "هر هفته، ۱۲ نوبت (برای مراسم هفتگی خودکار است)") +
        '<div class="pair">' +
        field(
          "capacity",
          "ظرفیت مشترک سانس",
          "number",
          12,
          "required min=1 max=1000",
        ) +
        field("price", "تومان برای هر نفر", "number", 0, "required min=0") +
        "</div>" +
        field("image", "نشانی تصویر اختیاری") +
        '<button class="on">انتشار سانس</button></form><section><h3>سانس‌های فعال</h3>' +
        r.events
          .filter((x) => !x.disabled)
          .map(
            (x) =>
              "<p>" +
              esc(x.title) +
              " · " +
              when(x.start) +
              '<button onclick="disableItem(\'event\',this)" data-id="' +
              x.id +
              '">توقف رزرو جدید</button></p>',
          )
          .join("") +
        "</section>") +
    "<h2>رزروها</h2>" +
    (orders
      .map(
        (x) =>
          "<article><b>" +
          esc(x.restaurant) +
          " • " +
          esc(x.title) +
          "</b><p>" +
          when(x.time) +
          " • " +
          money(x.count) +
          " نفر • " +
          money(x.total) +
          " تومان</p>" +
          esc(x.phone) +
          " • " +
          esc(x.note) +
          "<hr>" +
          x.status +
          " " +
          (personal
            ? x.time > Date.now() && ["درخواست", "تأیید"].includes(x.status)
              ? ["لغو"]
              : []
            : x.status === "درخواست"
              ? ["تأیید", "رد"]
              : x.status === "تأیید"
                ? x.time <= Date.now()
                  ? ["حضور"]
                  : ["لغو"]
                : []
          )
            .map(
              (t) =>
                '<button data-id="' +
                x.id +
                '" onclick="bookingAction(this,' +
                personal +
                ')">' +
                t +
                "</button>",
            )
            .join("") +
          "</article>",
      )
      .join("") || "<section>هنوز رزروی ثبت نشده است.</section>");
  if (personal) return;
  const f = el("eventForm");
  uploader(f, "بارگذاری عکس", (url) => (f.elements.image.value = url));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = values(f);
    await api("eventSave", {
      ...b,
      key,
      start: Date.parse(b.start + ":00+03:30"),
      price: +b.price,
      capacity: +b.capacity,
      repeat: !!b.repeat,
    });
    reservations();
  };
}
async function bookingAction(btn, mine) {
  if (confirm("ثبت وضعیت «" + btn.textContent + "»؟")) {
    await api("reservationStatus", {
      id: btn.dataset.id,
      status: btn.textContent,
      key,
    });
    reservations(mine);
  }
}
async function disableItem(kind, btn) {
  if (confirm("متوقف شود؟")) {
    await api("disable", { key, kind, id: btn.dataset.id });
    kind === "event" ? reservations() : campaigns();
  }
}
async function campaigns() {
  const pagePanel = el("panel");
  const { flags: f, ads, coupons } = await api("campaigns", { key });
  if (pagePanel && !pagePanel.isConnected) return;
  el("panel").innerHTML =
    '<form id="flags"><h2>مدیریت امکانات</h2>' +
    Object.entries({
      booking: "رزرو و مراسم",
      ads: "تبلیغات ویژه",
      club: "باشگاه و دعوت",
      coupons: "کد تخفیف",
      sms: "ارسال پیامک‌های تکمیلی فراز",
    })
      .map(([k, t]) => box(k, t, f[k]))
      .join("") +
    field(
      "points",
      "امتیاز هر ۱۰۰ هزار تومان خرید غذا (هر امتیاز ۱۰۰ تومان)",
      "number",
      f.points,
    ) +
    field("invite", "هدیه هر طرف دعوت، تومان", "number", f.invite) +
    field("birthday", "هدیه تولد، تومان", "number", f.birthday) +
    "<details><summary>پترن‌های فراز</summary>" +
    ["welcome", "status", "cart", "bulk"]
      .map((k, i) =>
        field(
          k,
          ["خوش‌آمد", "وضعیت سفارش", "یادآوری سبد", "گروهی"][i],
          "text",
          f[k] || "",
        ),
      )
      .join("") +
    '</details><button class="on">ذخیره امکانات</button></form><form id="ad"><h2>تبلیغ صفحه اول</h2><select name="shop">' +
    shopOptions() +
    "</select>" +
    field("title", "متن بنر", "text", "", "required") +
    field("image", "نشانی تصویر") +
    '<div class="pair">' +
    field("start", "شروع به وقت ایران", "datetime-local", "", "required") +
    field("end", "پایان به وقت ایران", "datetime-local", "", "required") +
    "</div>" +
    field("cost", "قیمت جایگاه به تومان", "number", 0) +
    box("featured", "جایگاه اول فهرست") +
    '<button class="on">ثبت تبلیغ</button></form>' +
    ads
      .map(
        (x) =>
          "<article>" +
          esc(x.title) +
          " • " +
          money(x.cost) +
          " تومان<br>نمایش " +
          money(x.views || 0) +
          " • کلیک " +
          money(x.clicks || 0) +
          " • سفارش تحویل‌شده " +
          money(x.orders) +
          (x.disabled
            ? " • متوقف"
            : '<button data-id="' +
              x.id +
              '" onclick="disableItem(\'ad\',this)">توقف</button>') +
          "</article>",
      )
      .join("") +
    '<form id="couponForm"><h2>کد تخفیف</h2>' +
    field("code", "کد انگلیسی") +
    '<select name="shop"><option value="">همه رستوران‌ها</option>' +
    shopOptions() +
    '</select><select name="kind"><option value="percent">درصدی</option><option value="fixed">تومان</option><option value="delivery">ارسال رایگان</option></select>' +
    field("zone", "نام محله اختیاری") +
    field("value", "مقدار تخفیف", "number", 10) +
    field("min", "حداقل مبلغ غذا", "number", 0) +
    field("share", "درصد سهم سقز فود از هزینه تخفیف", "number", 100) +
    field("limit", "سقف کل استفاده، هر مشتری یک بار", "number", 100) +
    field("end", "انقضا به وقت ایران", "datetime-local", "", "required") +
    box("first", "فقط اولین سفارش") +
    "<button>ساخت کد</button></form>" +
    coupons
      .map(
        (x) =>
          "<article>" +
          esc(x.id) +
          " • " +
          when(x.end) +
          (x.disabled
            ? " • غیرفعال"
            : '<button data-id="' +
              esc(x.id) +
              '" onclick="disableItem(\'coupon\',this)">توقف</button>') +
          "</article>",
      )
      .join("") +
    '<section><button onclick="gift()">اعتبار هدیه</button><button onclick="broadcast()">ارسال گروهی با رضایت کاربران</button></section>';
  uploader(el("ad"), "عکس بنر", (url) => (el("ad").elements.image.value = url));
  for (const [id, path] of [
    ["flags", "features"],
    ["ad", "adSave"],
    ["couponForm", "couponSave"],
  ]) {
    el(id).onsubmit = async (e) => {
      e.preventDefault();
      const b = values(e.target);
      for (const input of e.target.querySelectorAll("input")) {
        if (input.type === "number") b[input.name] = input.valueAsNumber;
        if (input.type === "checkbox") b[input.name] = input.checked;
        if (input.type === "datetime-local")
          b[input.name] = Date.parse(input.value + ":00+03:30");
      }
      await api(path, { ...b, key });
      await campaigns();
      alert("ثبت شد");
    };
  }
}
async function gift() {
  const phone = prompt("موبایل مشتری"),
    amount = +prompt("مبلغ هدیه به تومان");
  if (
    phone &&
    amount &&
    confirm(money(amount) + " تومان به " + phone + " هدیه داده شود؟")
  ) {
    await api("gift", { key, phone, amount });
    alert("ثبت شد");
  }
}
async function broadcast() {
  const text = prompt("مقدار متغیر پترن گروهی");
  if (
    text &&
    confirm("پیامک هزینه‌دار برای تمام اعضای رضایت‌داده ارسال شود؟")
  ) {
    const r = await api("broadcast", { key, text });
    alert(r.sent + " از " + r.total + " پذیرفته شد");
  }
}
async function club() {
  const x = await api("club");
  app.innerHTML =
    '<form id="member"><h2>باشگاه ' +
    esc(siteInfo.name) +
    "</h2><p>" +
    x.level +
    " • " +
    money(x.points) +
    " امتیاز • اعتبار خرید " +
    money(x.balance) +
    ' تومان</p><p>لینک دعوت</p><input dir="ltr" readonly onclick="this.select()" value="' +
    esc(location.origin) +
    "/?invite=" +
    x.code +
    '">' +
    (x.referred
      ? "معرف ثبت شده"
      : field(
          "ref",
          "کد معرف پیش از اولین خرید",
          "text",
          localStorage.invite || "",
        )) +
    field(
      "birth",
      "تاریخ تولد میلادی، فقط یک بار",
      "date",
      x.birth || "",
      x.birth ? "readonly" : "",
    ) +
    box("consent", "مایلم پیامک تبلیغاتی و یادآوری سبد دریافت کنم", x.consent) +
    '<button class="on">ذخیره و بررسی هدیه تولد</button></form>';
  el("member").onsubmit = async (e) => {
    e.preventDefault();
    const b = values(e.target);
    await api("clubSave", { ...b, consent: !!b.consent });
    localStorage.removeItem("invite");
    await club();
    alert("ذخیره شد");
  };
}
function setupPromo() {
  promo = null;
  if (!catalog.coupons && !catalog.club) return;
  el("pay").insertAdjacentHTML(
    "beforebegin",
    "<section>" +
      (catalog.coupons
        ? '<input id="promoCode" placeholder="کد تخفیف" oninput="updateBill()">'
        : "") +
      (catalog.club
        ? '<label><input id="useCredit" type="checkbox" style="width:auto" onchange="updateBill()">استفاده از اعتبار باشگاه</label>'
        : "") +
      '<button type="button" onclick="estimate()">اعمال تخفیف</button><b id="saving"></b></section>',
  );
}
async function estimate() {
  if (!token) return account();
  if (!q.some(Boolean) || fee === null)
    return alert("غذا و مقصد را انتخاب کنید");
  const request = ++estimateId,
    coupon = el("promoCode")?.value.trim(),
    useCredit = !!el("useCredit")?.checked;
  const quote = await api("estimate", {
    shop: s.id,
    courier: s.courier,
    pin,
    qty: q,
    extras: selectedExtras(),
    phone: me.phone,
    coupon,
    useCredit,
  });
  if (request !== estimateId || !el("saving")) return;
  promo = { coupon, useCredit, ...quote };
  el("saving").textContent =
    "تخفیف و اعتبار " + money(quote.discount + quote.credit) + " تومان";
  updateBill(true);
}
const invite = new URL(location.href).searchParams.get("invite");
if (invite && /^[a-f0-9]{12}$/.test(invite)) localStorage.invite = invite;
