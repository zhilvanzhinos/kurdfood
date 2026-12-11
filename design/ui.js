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
  el("brand").innerHTML = (c.logo ? pic(c.logo) : logo) + esc(c.name);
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
    '<input id="query" placeholder="جست‌وجوی غذا یا رستوران در ' +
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
    '</h2><select id="sort" onchange="sortShops()"><option value="">همه رستوران‌ها</option><option value="popular">محبوب‌ترین</option><option value="near">نزدیک‌ترین</option><option value="offer">تخفیف‌دار</option><option value="open">فقط باز</option></select></div><div id="grid"></div><section id="tracking"><input id="code" placeholder="کد پیگیری سفارش"><button onclick="track()">پیگیری سفارش</button><div id="state"></div></section>';
  const banners = siteInfo.banners.length
    ? siteInfo.banners
    : [
        {
          title: "امروز چی می‌چسبه؟",
          image: local.find((x) => x.image)?.image,
        },
        ...local
          .filter((x) => x.image)
          .slice(0, 3)
          .map((x) => ({ image: x.image, title: x.name, query: x.name })),
      ];
  const hero = el("hero");
  const render = () => {
    const x = banners[slide];
    hero.innerHTML =
      pic(x.image) +
      '<div class="pitch"><span>سفارش غذا در ' +
      esc(city) +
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
function show() {
  if (!el("grid")) return;
  const t = el("query").value.trim(),
    sort = el("sort").value;
  const matches = shops.filter(
    (s) =>
      s.city === city &&
      (!category || (s.category || "غذا") === category) &&
      [s.name, s.category, ...s.items.map((x) => x.name)]
        .join(" ")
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
  el("grid").innerHTML =
    matches
      .map(
        (x) =>
          '<article class="card"><div class="cover">' +
          (pic(x.image) || logo) +
          '<span class="badge">' +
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
      .join("") || "<section>رستورانی با این مشخصات پیدا نشد.</section>";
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
  app.insertAdjacentHTML(
    "afterbegin",
    '<div class="dash"><h2>' +
      (v ? "پنل رستوران" : "مدیریت " + esc(siteInfo.name)) +
      '</h2><div class="metrics">' +
      cards
        .map(
          ([label, n], i) =>
            "<div>" +
            label +
            "<h2>" +
            money(n) +
            "</h2><small>" +
            (i < 2 ? "تومان" : "سفارش") +
            "</small></div>",
        )
        .join("") +
      '</div><div class="chart"><b>فروش هفت روز اخیر · تومان</b><div class="bars">' +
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
      "</div></div></div>",
  );
  if (!v)
    app
      .querySelector("section")
      .insertAdjacentHTML(
        "afterbegin",
        '<button onclick="customize()">ظاهر، شهرها و تبلیغات</button><button onclick="members()">کاربران</button>',
      );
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
function invoice(i) {
  const o = data.orders[i],
    box = document.createElement("div");
  box.id = "receipt";
  box.innerHTML =
    "<h2>" +
    esc(o.shop) +
    "</h2>" +
    new Date(o.at).toLocaleString("fa-IR") +
    "<hr>" +
    o.items
      .map(
        (x) =>
          esc(x.name) + " × " + money(x.qty) + " — " + money(x.price * x.qty),
      )
      .join("<br>") +
    "<hr>ارسال " +
    money(o.total - o.subtotal) +
    "<h3>جمع " +
    money(o.total) +
    " تومان</h3>" +
    paymentText(o) +
    "<p>" +
    esc(o.address) +
    "</p>";
  document.body.append(box);
  window.print();
  box.remove();
}
function toggleTheme() {
  localStorage.theme = localStorage.theme === "dark" ? "light" : "dark";
  theme();
}
theme();
