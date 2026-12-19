let siteInfo,
  category = "",
  where,
  slide = 0,
  slideTimer,
  city = localStorage.city || "سقز";
const icon = (d) =>
  '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  d +
  '"/></svg>';
const logo = icon(
  "M2 17h20M4 17a8 8 0 0 1 16 0M12 9V6m-2 0h4M5 20h14M8 14l3-3 2 2 2-1",
);
const pic = (url) =>
  url ? '<img referrerpolicy="no-referrer" src="' + esc(url) + '">' : "";
function theme() {
  document.documentElement.classList.toggle(
    "dark",
    localStorage.theme === "dark",
  );
}
function brand() {
  const c = siteInfo;
  document.title = c.name + " | " + city;
  document.documentElement.style.setProperty("--brand", c.color);
  const header = el("brand");
  if (header.dataset.logo && !c.logo && c.name === "سقز فود") {
    const image = new Image();
    image.src = header.dataset.logo;
    image.alt = c.name;
    image.className = "wordmark";
    header.replaceChildren(image);
  } else {
    header.innerHTML = (c.logo ? pic(c.logo) : logo) + esc(c.name);
  }
  el("city").innerHTML = c.cities
    .map(
      (x) =>
        "<option " +
        (x === city ? "selected" : "") +
        ">" +
        esc(x) +
        "</option>",
    )
    .join("");
}
async function storefront() {
  if (!siteInfo.cities.includes(city)) city = siteInfo.cities[0];
  brand();
  category = "";
  where = null;
  slide = 0;
  if (region()?.paused) {
    app.innerHTML =
      "<section><h2>" +
      esc(city) +
      '</h2>سفارش و رزرو جدید در این شهر موقتاً متوقف است. <button onclick="account()">پیگیری از حساب من</button></section>';
    return;
  }
  const local = shops.filter((x) => x.city === city);
  const cats = [
    ...new Set([
      ...siteInfo.categories,
      ...local.map((x) => x.category || "غذا"),
    ]),
  ];
  app.innerHTML =
    '<aside id="hero"></aside><div class="search">' +
    icon("M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0") +
    '<input id="query" type="search" aria-label="جست‌وجوی غذا یا رستوران" placeholder="جست‌وجوی غذا یا رستوران در ' +
    esc(city) +
    '" oninput="show()"></div><div id="cats">' +
    ["همه", ...cats]
      .map(
        (c, i) =>
          '<button data-c="' +
          (i ? esc(c) : "") +
          '" onclick="choose(this)">' +
          (i
            ? pic(local.find((s) => s.category === c && s.image)?.image) || logo
            : icon("M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z")) +
          esc(c) +
          "</button>",
      )
      .join("") +
    '</div><div class="row heading"><h2>رستوران‌های ' +
    esc(city) +
    '</h2><select aria-label="مرتب‌سازی رستوران‌ها" id="sort" onchange="sortShops()"><option value="">همه رستوران‌ها</option><option value="popular">محبوب‌ترین</option><option value="near">نزدیک‌ترین</option><option value="offer">تخفیف‌دار</option><option value="open">فقط باز</option></select></div><div id="grid"></div><section id="tracking"><input id="code" placeholder="کد پیگیری سفارش"><button onclick="track()">پیگیری سفارش</button><div id="state"></div></section>';
  el("code").onkeydown = event => { if (event.key === "Enter") track(); };
  el("cats").hidden = !cats.length;
  const banners = siteInfo.banners.length
    ? siteInfo.banners
    : [
        {
          title: "امروز چی می‌چسبه؟",
          image: "/design/kebab.webp",
        },
        ...local
          .filter((x) => x.image)
          .slice(0, 3)
          .map((x) => ({ image: x.image, title: x.name, query: x.name })),
      ];
  specials();
  const promoted = catalog.ads.filter((x) =>
    local.some((y) => y.id === x.shop),
  );
  banners.unshift(
    ...promoted.map((x) => ({
      ...x,
      query: local.find((y) => y.id === x.shop).name,
    })),
  );
  const hero = el("hero");
  const render = () => {
    const x = banners[slide];
    if (x.id && x.end <= Date.now()) {
      home();
      return;
    }
    if (x.id) api("impression", { id: x.id }).catch(() => {});
    hero.innerHTML =
      pic(x.image) +
      '<div class="pitch"><span>سفارش غذا در ' +
      esc(city) +
      (x.id ? " · تبلیغ" : "") +
      "</span><h2>" +
      esc(x.title) +
      '</h2><button id="discover">مشاهده ' +
      (x.query ? "پیشنهاد" : "رستوران‌ها") +
      ' ←</button></div><div id="dots">' +
      banners
        .map(
          (_, i) =>
            '<button aria-label="بنر ' +
            (i + 1) +
            '" class="' +
            (slide === i ? "current" : "") +
            '"></button>',
        )
        .join("") +
      "</div>";
    el("discover").onclick = () => {
      clickedAd = x.id || "";
      if (x.id) api("impression", { id: x.id, click: true }).catch(() => {});
      el("query").value = x.query || "";
      choose(el("cats").firstChild);
      el("grid").scrollIntoView();
    };
    Array.from(el("dots").children).forEach(
      (btn, i) =>
        (btn.onclick = () => {
          slide = i;
          render();
        }),
    );
  };
  render();
  clearInterval(slideTimer);
  if (
    banners.length > 1 &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    slideTimer = setInterval(() => {
      if (!hero.isConnected) return clearInterval(slideTimer);
      if (!hero.matches(":hover,:focus-within")) {
        slide = (slide + 1) % banners.length;
        render();
      }
    }, 6500);
  choose(el("cats").firstChild);
}
function choose(btn) {
  category = btn.dataset.c;
  for (const x of el("cats").children) x.classList.toggle("picked", btn === x);
  show();
}
function sortShops() {
  if (el("sort").value !== "near") return show();
  if (!navigator.geolocation) return alert("موقعیت در دسترس نیست");
  navigator.geolocation.getCurrentPosition(
    (p) => {
      where = p.coords;
      show();
    },
    () => {
      if (el("sort")) {
        el("sort").value = "";
        show();
      }
      alert("برای مرتب‌سازی دسترسی به موقعیت لازم است");
    },
  );
}
function distance(s) {
  return Math.hypot(
    (s.location.lat - where.latitude) * 111,
    (s.location.lng - where.longitude) *
      111 *
      Math.cos((where.latitude * Math.PI) / 180),
  );
}
function score(s) {
  return s.reviews.reduce((a, r) => a + r.stars, 0) / (s.reviews.length || 1);
}
function resetSearch() {
  el("query").value = el("sort").value = "";
  choose(el("cats").firstChild);
  el("query").focus();
}
function show() {
  if (!el("grid")) return;
  const normalize = value => value.replaceAll("ي","ی").replaceAll("ك","ک").replace(/[\s‌]+/g,"").toLowerCase();
  const t = normalize(el("query").value),
    sort = el("sort").value;
  const matches = shops.filter(
    (s) =>
      s.city === city &&
      (!category || (s.category || "غذا") === category) &&
      normalize([s.name, s.category, ...s.items.map((x) => x.name)].join(" "))
        .includes(t) &&
      (sort !== "near" || (where && s.location)) &&
      (sort !== "offer" || (s.discount && s.until > Date.now())) &&
      (sort !== "open" || s.open),
  );
  matches.sort((a, b) =>
    sort === "popular"
      ? score(b) - score(a)
      : sort === "near"
        ? distance(a) - distance(b)
        : Number(b.open) - Number(a.open),
  );
  const featured = (s) =>
    catalog.ads.some(
      (a) => a.featured && a.shop === s.id && a.end > Date.now(),
    );
  if (!sort) matches.sort((a, b) => Number(featured(b)) - Number(featured(a)));
  el("grid").innerHTML =
    matches
      .map(
        (x) =>
          '<article class="card"><div class="cover">' +
          (pic(x.image) || logo) +
          '<span class="badge">' +
          (featured(x) ? "ویژه • تبلیغ • " : "") +
          (x.open ? "باز" : "بسته") +
          "</span>" +
          (x.discount && x.until > Date.now()
            ? '<span class="off">' +
              money(x.discount) +
              '٪ <time data-end="' +
              x.until +
              '"></time></span>'
            : "") +
          '</div><div class="row"><h3>' +
          esc(x.name) +
          '</h3><span class="rating">★ ' +
          (score(x)
            ? score(x).toLocaleString("fa-IR", { maximumFractionDigits: 1 })
            : "جدید") +
          "</span></div><small>" +
          esc(x.category) +
          " · " +
          money(x.minutes) +
          " دقیقه" +
          (sort === "near"
            ? " · فاصله مستقیم " + distance(x).toFixed(1) + " کیلومتر"
            : "") +
          '</small><hr><div class="row"><span>' +
          courierName(x.courier) +
          "<br>" +
          money(
            x.zones?.length
              ? Math.min(...x.zones.map((z) => z.fee))
              : x.delivery,
          ) +
          ' تومان</span><button class="on" ' +
          (x.open ? "" : "disabled") +
          ' onclick="menu(' +
          shops.indexOf(x) +
          ')">' +
          (x.open ? "مشاهده منو" : esc(x.start || "بسته")) +
          "</button></div></article>",
      )
      .join("") || (t || sort || category
        ? '<section class="empty">نتیجه‌ای پیدا نشد. <button onclick="resetSearch()">پاک کردن فیلترها</button></section>'
        : '<section class="empty"><b>هنوز رستورانی در این شهر ثبت نشده است.</b><br><button onclick="account()">حساب من و ثبت رستوران</button></section>');
  tickDeals();
}
function tickDeals() {
  for (const x of document.querySelectorAll("time[data-end]")) {
    const n = Math.ceil((Number(x.dataset.end) - Date.now()) / 1000);
    x.textContent =
      n > 0
        ? [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
            .map((v) => String(v).padStart(2, "0"))
            .join(":")
        : "پایان تخفیف";
  }
}
setInterval(tickDeals, 1000);
function dashboard(v) {
  const previous = app.querySelector(".dash");
  const expanded = previous?.querySelector("details")?.open;
  const sales = el("sales");
  previous?.remove();
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tehran" });
  const date = (o) =>
    fmt.format(new Date(o.collectedAt || o.deliveredAt || o.at));
  const sold = data.orders.filter((x) => x.status === "تحویل");
  const days = Array.from(
    { length: 7 },
    (_, i) => new Date(Date.now() - (6 - i) * 86400000),
  );
  const series = days.map((day) =>
    sold
      .filter((x) => date(x) === fmt.format(day))
      .reduce((a, o) => a + o.subtotal, 0),
  );
  const mon = (d) =>
    new Intl.DateTimeFormat("fa-IR", {
      year: "numeric",
      month: "numeric",
      timeZone: "Asia/Tehran",
    }).format(d);
  const income = sold
    .filter((o) => mon(new Date(o.collectedAt || o.at)) === mon(new Date()))
    .reduce((a, o) => a + (v ? o.subtotal - o.commission : o.commission), 0);
  const cards = [
    ["فروش غذای امروز", series[6]],
    [v ? "سهم ماه فروشگاه" : "کمیسیون این ماه", income],
    [
      "سفارش‌های باز",
      data.orders.filter((x) => !["تحویل", "لغو"].includes(x.status)).length,
    ],
  ];
  app.querySelector(".workbody").insertAdjacentHTML(
    "afterbegin",
    '<div class="dash"><div class="metrics">' +
      cards
        .map(
          ([label, n], i) =>
            "<div><span>" +
            label +
            "</span><h2>" +
            money(n) +
            "</h2><small>" +
            (i < 2 ? "تومان" : "سفارش") +
            "</small></div>",
        )
        .join("") +
      '</div><details class="chart"><summary>گزارش فروش و کرایه‌ها</summary><b>فروش هفت روز اخیر · تومان</b><div class="bars">' +
      series
        .map(
          (n, i) =>
            "<div><small>" +
            money(n) +
            '</small><div style="height:' +
            (3 + (70 * n) / Math.max(1, ...series)) +
            'px"></div>' +
            days[i].toLocaleDateString("fa-IR", {
              weekday: "short",
              timeZone: "Asia/Tehran",
            }) +
            "</div>",
        )
        .join("") +
      '</div><div id="sales"></div></details></div>',
  );
  if (expanded) app.querySelector(".chart").open = true;
  if (sales) el("sales").replaceWith(sales);
}
function members() {
  el("panel").innerHTML =
    "<section><h2>مدیریت کاربران</h2>" +
    data.members
      .map(
        (m, i) =>
          '<div class="row">' +
          esc(m.id) +
          '<button onclick="blockMember(' +
          i +
          ')">' +
          (m.blocked ? "رفع مسدودی" : "مسدود کردن") +
          "</button></div>",
      )
      .join("") +
    "</section>";
}
async function blockMember(i) {
  const m = data.members[i];
  if (!confirm("تغییر دسترسی " + m.id + "؟")) return;
  await api("block", { key, phone: m.id, blocked: !m.blocked });
  m.blocked = !m.blocked;
  members();
}
function customize() {
  const c = siteInfo;
  el("panel").innerHTML =
    '<form id="custom"><h2>ظاهر و محدوده فعالیت</h2><label>نام سایت<input name="name" required value="' +
    esc(c.name) +
    '"></label><label>رنگ اصلی<input type="color" name="color" value="' +
    esc(c.color) +
    '"></label><label>نشانی لوگو<input name="logo" value="' +
    esc(c.logo) +
    '"></label><label>شهرها، هر خط یک شهر<textarea name="cities">' +
    esc(c.cities.join("\n")) +
    '</textarea></label><label>دسته‌های پیشنهادی، هر خط یک عنوان<textarea name="categories">' +
    esc(c.categories.join("\n")) +
    '</textarea></label><label>بنرها، هر خط عنوان | نشانی تصویر | عبارت جست‌وجو<textarea name="banners">' +
    esc(
      c.banners.map((x) => [x.title, x.image, x.query].join("|")).join("\n"),
    ) +
    '</textarea></label><button class="on">ذخیره و نمایش</button></form>';
  const f = el("custom");
  uploader(f, "آپلود لوگو", (url) => (f.elements.logo.value = url));
  uploader(
    f,
    "افزودن عکس بنر",
    (url) => (f.elements.banners.value += "\nپیشنهاد روز|" + url + "|"),
  );
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f)),
      lines = (s) =>
        s
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean);
    await api("siteSave", {
      key,
      ...b,
      cities: lines(b.cities),
      categories: lines(b.categories),
      banners: lines(b.banners).map((t) => {
        const [title, image, query] = t.split("|").map((v) => v.trim());
        return { title, image, query };
      }),
    });
    home();
  };
}
function uploader(f, title, done) {
  const label = document.createElement("label");
  label.innerHTML =
    title +
    '<input type="file" accept="image/jpeg,image/png,image/webp"><small></small>';
  f.querySelector("button.on").before(label);
  label.querySelector("input").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const msg = label.querySelector("small");
    msg.textContent = "در حال بارگذاری…";
    try {
      const img = await createImageBitmap(file),
        canvas = document.createElement("canvas"),
        scale = Math.min(1, 860 / Math.max(img.width, img.height));
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      img.close();
      const jpeg = canvas.toDataURL("image/jpeg", 0.78).split(",")[1];
      if (jpeg.length > 470000) throw Error("تصویر کوچک‌تری انتخاب کنید");
      done(await api("upload", { key, jpeg }));
      msg.textContent = "بارگذاری شد. فرم را ذخیره کنید.";
    } catch (err) {
      msg.textContent = err.message;
    }
  };
}
function extraShop(f, x) {
  const value = (k) => esc(x[k] || "");
  const until = x.until
    ? new Date(x.until - new Date(x.until).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";
  f.insertAdjacentHTML(
    "afterbegin",
    '<h2>مشخصات فروشگاه</h2><label>شهر<select name="city">' +
      siteInfo.cities
        .map(
          (c) =>
            "<option " +
            (c === x.city ? "selected" : "") +
            ">" +
            esc(c) +
            "</option>",
        )
        .join("") +
      '</select></label><button type="button" id="storePin">ثبت موقعیت فعلی رستوران</button><small id="pinStatus"></small><div class="pair"><label>باز شدن به وقت ایران<input name="start" type="time" value="' +
      value("start") +
      '"></label><label>بسته شدن<input name="end" type="time" value="' +
      value("end") +
      '"></label><label>درصد تخفیف کل منو<input type="number" min="0" max="90" name="discount" value="' +
      (x.discount || 0) +
      '"></label><label>پایان تخفیف به وقت دستگاه<input type="datetime-local" name="until" value="' +
      until +
      '"></label></div>',
  );
  f.storePoint = x.location;
  el("pinStatus").textContent = x.location ? "ثبت شده" : "ثبت نشده";
  el("storePin").onclick = () =>
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        f.storePoint = { lat: c.latitude, lng: c.longitude };
        el("pinStatus").textContent = "موقعیت انتخاب شد، ذخیره کنید";
      },
      () => alert("موقعیت در دسترس نیست"),
    );
  uploader(f, "عکس رستوران", (url) => (f.elements.image.value = url));
  f.querySelector("button.on").insertAdjacentHTML(
    "beforebegin",
    '<label>شماره خط غذا در منو برای بارگذاری عکس<input type="number" id="line" min="1" value="1"></label>',
  );
  uploader(f, "عکس غذا", (url) => {
    const rows = f.elements.items.value.split("\n"),
      i = +el("line").value - 1;
    if (!rows[i]) throw Error("شماره خط غذا را بررسی کنید");
    const row = rows[i].split("|");
    row[2] = url;
    rows[i] = row.join("|");
    f.elements.items.value = rows.join("\n");
  });
}
let extras = [];
function editExtras(f, x) {
  f.elements.items.parentElement.insertAdjacentHTML(
    "afterend",
    '<section id="extraEditor"><h3>اقلام جانبی اختیاری</h3><small>قیمت هر واحد به تومان است. برای قلم رایگان صفر وارد کنید.</small><div id="extraRows"></div><button type="button" onclick="addExtra()">+ قلم جدید</button><button type="button" onclick="addExtra({name: &quot;قاشق و چنگال&quot;})">+ قاشق و چنگال</button><button type="button" onclick="addExtra({name: &quot;نان اضافه&quot;})">+ نان اضافه</button></section>',
  );
  for (const row of x.extras || []) addExtra(row);
}
function addExtra(x = {}) {
  const row = document.createElement("div");
  row.className = "extraRow";
  row.dataset.id = x.id || "";
  row.innerHTML =
    '<label>نام قلم<input required maxlength="60" value="' +
    esc(x.name || "") +
    '"></label><label>قیمت واحد<input required type="number" min="0" max="1000000000" value="' +
    (x.price ?? 0) +
    '"></label><label>سقف تعداد<input required type="number" min="1" max="30" value="' +
    (x.limit ?? 10) +
    '"></label><button type="button">حذف</button>';
  row.querySelector("button").onclick = () => row.remove();
  el("extraRows").append(row);
}
function readExtras() {
  return Array.from(el("extraRows").children, (row) => {
    const [name, price, limit] = row.querySelectorAll("input");
    return {
      id: row.dataset.id,
      name: name.value.trim(),
      price: price.valueAsNumber,
      limit: limit.valueAsNumber,
    };
  });
}
function checkoutExtras() {
  extras = (s.extras || []).map((x) => ({ ...x, qty: 0 }));
  el("phone").insertAdjacentHTML(
    "beforebegin",
    '<div class="extraBox">' +
      (extras.length
        ? "<h3>کنار غذا چی می‌خوای؟</h3><small>انتخاب این موارد اختیاری است.</small>" +
          extras
            .map(
              (x, i) =>
                '<div class="row"><div>' +
                esc(x.name) +
                "<br><small>" +
                (x.price ? money(x.price) + " تومان" : "رایگان") +
                '</small></div><div><button type="button" id="inc' +
                i +
                '" onclick="alterExtra(' +
                i +
                ',1)">+</button> <span id="extra' +
                i +
                '">۰</span> <button type="button" id="dec' +
                i +
                '" disabled onclick="alterExtra(' +
                i +
                ',-1)">−</button></div></div>',
            )
            .join("")
        : "") +
      '<label>توضیحات برای رستوران (اختیاری)<textarea id="customerNote" maxlength="500" placeholder="مثلاً بدون پیاز، سس جدا باشد"></textarea></label></div>',
  );
  el("pay").insertAdjacentHTML("beforebegin", '<div id="priceLines"></div>');
}
function alterExtra(i, step) {
  const x = extras[i];
  x.qty = Math.min(x.limit, Math.max(0, x.qty + step));
  el("extra" + i).textContent = money(x.qty);
  el("inc" + i).disabled = x.qty === x.limit;
  el("dec" + i).disabled = !x.qty;
  updateBill();
}
function selectedExtras() {
  return extras.filter((x) => x.qty).map(({ id, qty }) => ({ id, qty }));
}
function extrasCost() {
  return extras.reduce((a, x) => a + x.qty * x.price, 0);
}
function line(title, value) {
  return (
    '<div class="billLine"><span>' +
    title +
    "</span><span>" +
    value +
    "</span></div>"
  );
}
function bill() {
  const food = q.reduce((n, v, i) => n + v * s.items[i].price, 0);
  el("priceLines").innerHTML =
    line("غذا", money(food)) +
    line("اقلام جانبی", money(extrasCost())) +
    line("ارسال", fee === null ? "انتخاب مقصد" : money(fee)) +
    (promo
      ? line("تخفیف و اعتبار", money(promo.discount + promo.credit))
      : "") +
    "<b>" +
    line("قابل پرداخت", fee === null ? "—" : money(total()) + " تومان") +
    "</b>";
}
function orderDetails(o) {
  return (
    ((o.extras || []).length
      ? '<div class="sideDetails">اقلام جانبی • ' +
        o.extras
          .map(
            (x) =>
              esc(x.name) +
              " × " +
              money(x.qty) +
              " (" +
              money(x.qty * x.price) +
              " تومان)",
          )
          .join("، ") +
        "</div>"
      : "") +
    (o.note
      ? '<div class="customerNote"><strong>توضیحات مشتری</strong><div>' +
        esc(o.note) +
        "</div></div>"
      : "")
  );
}
function invoice(i, kitchen = false) {
  const o = data.orders[i],
    box = document.createElement("dialog");
  el("receipt")?.remove();
  box.id = "receipt";
  const rows = (items) =>
    items
      .map((x) =>
        line(
          money(x.qty) + " × " + esc(x.name),
          kitchen ? "" : money(x.qty * x.price),
        ),
      )
      .join("");
  box.innerHTML =
    '<div class="printBar"><select aria-label="عرض کاغذ"><option value="80">رول ۸۰ میلی‌متر</option><option value="58">رول ۵۸ میلی‌متر</option><option value="210">A4</option></select><button class="on">چاپ</button><button>بستن</button></div><div class="slip"><h2>' +
    esc(o.shop) +
    "</h2><h3>" +
    (kitchen ? "برگه آشپزخانه" : "فاکتور مشتری • تومان") +
    '</h3><div dir="ltr">#' +
    esc(o.id.slice(0, 8).toUpperCase()) +
    "</div>" +
    new Date(o.at).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" }) +
    "<hr>" +
    line("وضعیت", esc(o.status)) +
    line("ارسال", courierName(o.courier)) +
    "<hr>" +
    rows(o.items) +
    ((o.extras || []).length ? "<hr><b>اقلام جانبی</b>" + rows(o.extras) : "") +
    (o.note
      ? '<div class="customerNote"><b>توضیحات مشتری</b><div>' +
        esc(o.note) +
        "</div></div>"
      : "") +
    (kitchen
      ? ""
      : "<hr>" +
        line("غذا", money(o.subtotal)) +
        line("اقلام جانبی", money(o.extraTotal || 0)) +
        line("ارسال", money(o.shipping?.fee ?? o.total - o.subtotal)) +
        line("تخفیف و اعتبار", money((o.discount || 0) + (o.credit || 0))) +
        "<hr><h3>" +
        line("جمع", money(o.total)) +
        "</h3>" +
        paymentText(o) +
        "<hr>" +
        esc(o.phone) +
        "<br>" +
        esc(o.address)) +
    "</div>";
  document.body.append(box);
  const picker = box.querySelector("select");
  picker.value = localStorage.printWidth || "80";
  picker.onchange = () => {
    localStorage.printWidth = picker.value;
    box.style.setProperty(
      "--slipWidth",
      { 58: 48, 80: 70, 210: 180 }[picker.value] + "mm",
    );
  };
  picker.onchange();
  const [printBtn, closeBtn] = box.querySelectorAll("button");
  printBtn.onclick = () => window.print();
  closeBtn.onclick = () => box.close();
  box.onclose = () => box.remove();
  box.showModal();
}
function toggleTheme() {
  localStorage.theme = localStorage.theme === "dark" ? "light" : "dark";
  theme();
}
theme();
function prepaid(o) {
  return o.payment === "wallet" || o.payment === "zibal";
}
async function wallet(shop = null) {
  const pagePanel = el("panel");
  const info = await api("money", { shop });
  if (pagePanel && !pagePanel.isConnected) return;
  (pagePanel || app).innerHTML =
    '<section><button onclick="' +
    (shop ? "admin(true)" : "account()") +
    '">بازگشت</button><h2>' +
    (shop ? "مطالبات فروش آنلاین" : "کیف پول من") +
    "</h2><h2>" +
    money(info.balance) +
    " تومان</h2><small>" +
    (shop
      ? "فقط سهم فروشگاه از سفارش‌های پیش‌پرداخت تحویل‌شده"
      : "موجودی قابل استفاده در سفارش بعدی") +
    "</small>" +
    (info.enabled && !shop
      ? '<form id="topup"><label>مبلغ شارژ به تومان<input type="number" min="10000" max="50000000" value="100000" required></label><button class="on">شارژ با زیبال</button></form>'
      : "") +
    (info.balance > 0
      ? '<form id="withdraw"><h3>درخواست برداشت</h3><input type="number" min="1" max="' +
        info.balance +
        '" placeholder="تومان" required><input dir="ltr" placeholder="IR…" pattern="IR[0-9]{24}" maxlength="26" required><button>ثبت درخواست برداشت</button></form>'
      : "") +
    "<h3>گردش حساب</h3>" +
    info.pending
      .map(
        (p) =>
          "<p>تأیید نشده • " +
          money(p.total) +
          ' تومان <button onclick="recheck(this)" data-id="' +
          p.id +
          '">بررسی زیبال</button></p>',
      )
      .join("") +
    (info.entries
      .map(
        (x) =>
          "<article>" +
          esc(x.label) +
          " • " +
          money(x.amount) +
          " تومان<br><small>" +
          new Date(x.at).toLocaleString("fa-IR") +
          " " +
          esc(x.receipt || "") +
          "</small></article>",
      )
      .join("") || "<p>هنوز تراکنشی ثبت نشده است.</p>") +
    "</section>";
  if (el("topup"))
    el("topup").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      f.elements[1].disabled = true;
      try {
        const p = await api("charge", { amount: +f.elements[0].value });
        location.assign(p.redirect);
      } finally {
        f.elements[1].disabled = false;
      }
    };
  if (el("withdraw"))
    el("withdraw").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      if (
        !confirm(
          "مبلغ تا بررسی مدیر از موجودی قابل استفاده کم می‌شود. ادامه می‌دهید؟",
        )
      )
        return;
      f.elements[2].disabled = true;
      try {
        await api("withdraw", {
          shop,
          amount: +f.elements[0].value,
          iban: f.elements[1].value,
        });
        wallet(shop);
      } finally {
        f.elements[2].disabled = false;
      }
    };
}
async function recheck(btn) {
  btn.disabled = true;
  try {
    const r = await api("recheck", { id: btn.dataset.id, key });
    alert(
      r.paid
        ? "پرداخت تأیید شد. حساب و سفارش‌ها را بررسی کنید."
        : "هنوز تأیید نشده است. در صورت کسر مبلغ دوباره پرداخت نکنید.",
    );
    if (key) await admin();
    else await wallet();
  } finally {
    btn.disabled = false;
  }
}
function report() {
  const fmt = new Intl.DateTimeFormat("fa-IR", {
    timeZone: "Asia/Tehran",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const period = el("period").value;
  const list = data.orders.filter(
    (o) =>
      o.status === "تحویل" &&
      fmt
        .format(new Date(o.deliveredAt || o.collectedAt || o.at))
        .startsWith(period),
  );
  let rest = 0,
    platform = 0,
    drivers = 0;
  for (const o of list) {
    const d = o.courier === "platform" ? o.shipping?.fee || 0 : 0;
    drivers += d;
    platform += o.commission - (o.subsidy || 0);
    rest += o.total - d - o.commission + (o.subsidy || 0);
  }
  el("report").innerHTML =
    '<div class="metrics">' +
    [
      ["سهم رستوران", rest],
      ["کمیسیون پس از یارانه", platform],
      ["کرایه پیک سقز فود", drivers],
    ]
      .map(
        ([label, n]) =>
          "<div>" + label + "<h3>" + money(n) + " تومان</h3></div>",
      )
      .join("") +
    "</div>تعداد تحویل " +
    money(list.length) +
    " • مبلغ کل " +
    money(rest + platform + drivers) +
    " تومان";
}
async function finance() {
  const pagePanel = el("panel");
  const [g, m] = await Promise.all([
    api("gateway", { key }),
    api("finance", { key }),
  ]);
  if (pagePanel && !pagePanel.isConnected) return;
  const today = new Date().toLocaleDateString("fa-IR", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  el("panel").innerHTML =
    '<section><h2>گزارش مالی</h2><select id="period" onchange="report()"><option value="' +
    today +
    '">امروز</option><option value="' +
    today.slice(0, -3) +
    '">ماه جاری</option><option value="">کل دوره</option></select><div id="report"></div></section><form id="gatewayForm"><h2>درگاه زیبال</h2><label><input style="width:auto" type=checkbox name=enabled ' +
    (g.enabled ? "checked" : "") +
    '> پرداخت آنلاین فعال باشد</label><label>دامنه عمومی سایت<input type=url dir=ltr name=origin placeholder="https://example.ir" value="' +
    esc(g.origin || "https://saqqezfood.ir") +
    '"></label><label>مرچنت زیبال<input name=merchant type=password autocomplete=new-password placeholder="' +
    (g.configured ? "خالی بگذارید تا کد فعلی حفظ شود" : "کد پذیرنده") +
    '"></label><p>آدرس بازگشت <b dir="ltr" id="callback"></b></p><button class="on">ذخیره تنظیمات زیبال</button></form><section><h2>درخواست‌های برداشت</h2>' +
    (m.withdrawals
      .map(
        (w) =>
          "<article>" +
          w.phone +
          " • " +
          (w.shop ? "فروشگاه" : "مشتری") +
          " • " +
          money(w.amount) +
          ' تومان<br><b dir="ltr">' +
          esc(w.iban) +
          "</b><br>" +
          esc(w.state) +
          " " +
          esc(w.receipt || "") +
          (w.state === "در انتظار"
            ? '<button data-id="' +
              w.id +
              '" onclick="payout(this,true)">ثبت رسید واریز</button><button data-id="' +
              w.id +
              '" onclick="payout(this,false)">رد درخواست</button>'
            : "") +
          "</article>",
      )
      .join("") || "درخواستی ثبت نشده است.") +
    "</section><section><h2>تراکنش‌های زیبال</h2>" +
    m.transactions
      .map(
        (p) =>
          "<article>" +
          esc(p.id) +
          " • " +
          p.phone +
          " • " +
          money(p.total) +
          " تومان " +
          (p.state === "paid"
            ? "تأیید شده • " + esc(p.reference)
            : '<button data-id="' +
              p.id +
              '" onclick="recheck(this)">بررسی مجدد</button>') +
          "</article>",
      )
      .join("") +
    "</section>";
  report();
  const f = el("gatewayForm");
  f.elements.origin.oninput = () =>
    (el("callback").textContent =
      f.elements.origin.value.replace(/\/$/, "") + "/zibal/return");
  f.elements.origin.oninput();
  f.onsubmit = async (e) => {
    e.preventDefault();
    await api("gatewaySave", {
      key,
      enabled: f.elements.enabled.checked,
      origin: f.elements.origin.value.trim().replace(/\/$/, ""),
      merchant: f.elements.merchant.value.trim(),
    });
    await finance();
    alert("تنظیمات ذخیره شد");
  };
}
async function payout(btn, accept) {
  const receipt = accept
    ? prompt("فقط پس از انتقال بانکی، شماره رسید را وارد کنید")
    : "";
  if (accept ? !receipt : !confirm("مبلغ به مانده حساب برگردد؟")) return;
  await api("payout", { key, id: btn.dataset.id, accept, receipt });
  finance();
}
async function landing() {
  const url = new URL(location.href);
  if (!url.searchParams.has("payment")) {
    await home();
    const id = url.hash.slice(1);
    const i = shops.findIndex((x) => x.id === id);
    if (i >= 0) {
      history.replaceState(null, "", "/");
      city = shops[i].city;
      brand();
      await menu(i);
    }
    return;
  }
  const id = url.searchParams.get("tracking");
  let receipt;
  if (id && token)
    try {
      receipt = await api("receipt", { id });
    } catch {}
  history.replaceState(null, "", "/");
  app.innerHTML =
    "<section><h2>" +
    (receipt
      ? receipt.refund
        ? "مبلغ به کیف پول برگشت"
        : receipt.charge
          ? "کیف پول شارژ شد"
          : "پرداخت تأیید و سفارش ثبت شد"
      : "وضعیت پرداخت را بررسی کنید") +
    "</h2><p>" +
    (receipt
      ? money(receipt.amount) + " تومان • " + esc(id)
      : "در صورت کسر مبلغ، از حساب من و کیف پول وضعیت تراکنش را بررسی کنید و دوباره پرداخت نکنید.") +
    '</p><button onclick="account()">حساب من</button></section>';
}

const navigationIcons = [
  "M3 10l9-7 9 7v11h-7v-7h-4v7H3z",
  "M20 21v-2a8 6 0 0 0-16 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  "M3 5h12v12H3zM15 9h4l3 5v3h-7M8 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0M20 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
];
document.querySelectorAll("body > nav button").forEach((button, i) => {
  button.insertAdjacentHTML("afterbegin", icon(navigationIcons[i]));
});
