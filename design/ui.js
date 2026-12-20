let siteInfo,
  category = "",
  where,
  slide = 0,
  slideTimer,
  city = isDemo ? "سقز" : localStorage.city || "سقز";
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
      ...siteInfo.storeTypes,
      ...[...siteInfo.categories, ...local.map(x => x.category)]
        .filter(c => c && c !== "غذا" && !knownType(c)),
    ]),
  ];
  app.innerHTML =
    '<div class="welcome"><aside id="hero"></aside><div class="search">' +
    icon("M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0") +
    '<input id="query" type="search" aria-label="جست‌وجوی غذا یا فروشگاه" placeholder="جست‌وجوی غذا یا فروشگاه در ' +
    esc(city) +
    '" oninput="show()"><button aria-label="نمایش نتایج" class="on" onclick="showResults()">←</button></div></div><div class="browse-title"><h2>چی میل داری؟</h2><button id="all-types" aria-expanded="false" onclick="expandTypes(this)">همه دسته‌ها</button></div><div id="cats">' +
    ["همه", ...cats]
      .map(
        (c, i) =>
          '<button data-c="' +
          (i ? esc(c) : "") +
          '" onclick="choose(this)">' +
          (i
            ? typeIcon(c)
            : icon("M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z")) +
          esc(c) +
          "</button>",
      )
      .join("") +
    '</div><div class="filters"><div class="now-bar"><button type="button" id="food-now" aria-pressed="false" onclick="toggleAvailable()">الان کی غذا داره؟</button><span id="now-count" aria-live="polite"></span></div><div class="row heading"><h2>فروشگاه‌های ' +
    esc(city) +
    '</h2><select aria-label="مرتب‌سازی فروشگاه‌ها" id="sort" onchange="sortShops()"><option value="">همه فروشگاه‌ها</option><option value="popular">محبوب‌ترین</option><option value="near">نزدیک‌ترین</option><option value="offer">تخفیف‌دار</option><option value="open">فقط باز</option></select></div></div><div id="grid"></div><section id="tracking"><input id="code" placeholder="کد پیگیری سفارش"><button onclick="track()">پیگیری سفارش</button><div id="state"></div></section>';
  el("query").onkeydown = event => { if (event.key === "Enter") showResults(); };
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
      (x.query ? "پیشنهاد" : "فروشگاه‌ها") +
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
function showResults() {
  el("query").blur();
  document.querySelector(".filters").scrollIntoView({block:"start"});
}
function expandTypes(btn) {
  const expanded = el("cats").classList.toggle("expanded");
  btn.setAttribute("aria-expanded", String(expanded));
  btn.textContent = expanded ? "بستن دسته‌ها" : "همه دسته‌ها";
}
function choose(btn) {
  category = btn.dataset.c;
  for (const x of el("cats").children) {
    x.classList.toggle("picked", btn === x);
    x.setAttribute("aria-pressed", String(btn === x));
  }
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
  el("food-now").setAttribute("aria-pressed", "false");
  el("query").value = el("sort").value = "";
  choose(el("cats").firstChild);
  el("query").focus();
}
function toggleAvailable() {
  const button = el("food-now");
  button.setAttribute("aria-pressed", button.getAttribute("aria-pressed") !== "true");
  show();
}
function show() {
  if (!el("food-now")) return;
  const t = normalizeFood(el("query").value), sort = el("sort").value;
  const now = el("food-now").getAttribute("aria-pressed") === "true";
  const matches = shops.filter(shop => {
    if (shop.city !== city || (category && !matchesType(shop, category))) return false;
    if (now && !shop.open) return false;
    const available = shop.items.filter(item => !item.sold);
    if (now && !available.length) return false;
    const matchingFood = shop.items.filter(item => normalizeFood(item.name).includes(t));
    const textMatch = [shop.name, typeOfStore(shop), shop.category].some(v => normalizeFood(v).includes(t));
    if (matchingFood.length ? now && !matchingFood.some(item => !item.sold) : !textMatch) return false;
    return (sort !== "near" || (where && shop.location)) &&
      (sort !== "offer" || (shop.discount && shop.until > Date.now())) &&
      (sort !== "open" || shop.open);
  });
  el("now-count").textContent = now ? money(matches.length) + " فروشگاه آمادهٔ سفارش" : "";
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
          '<span class="badge' + (x.open && x.items.some(item => !item.sold) ? " ready" : "") + '">' +
          (featured(x) ? "ویژه • تبلیغ • " : "") +
          (x.open ? x.items.some(item => !item.sold) ? "باز" : "اتمام موجودی" : "بسته") +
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
          esc(typeOfStore(x)) + (x.category && x.category !== "غذا" && !knownType(x.category) ? " · " + esc(x.category) : "") +
          " · " +
          money(x.minutes) +
          " دقیقه" +
          (sort === "near"
            ? " · فاصله مستقیم " + distance(x).toFixed(1) + " کیلومتر"
            : "") +
          '</small>' + scheduleDetails(x) +
          (now ? '<div class="available-food">' + esc(x.items.filter(i => !i.sold)
            .sort((a,b) => Number(normalizeFood(b.name).includes(t)) - Number(normalizeFood(a.name).includes(t)))
            .slice(0, 3).map(i => i.name).join("، ")) + '</div>' : "") +
          '<hr><div class="row"><span>' +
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
          (x.open ? "مشاهده منو" : "بسته") +
          "</button></div></article>",
      )
      .join("") || (now || t || sort || category
        ? '<section class="empty">' + (now ? "در این جست‌وجو فعلاً غذای موجودی نیست." : "نتیجه‌ای پیدا نشد.") + ' <button onclick="resetSearch()">پاک کردن فیلترها</button></section>'
        : '<section class="empty"><b>هنوز فروشگاهی در این شهر ثبت نشده است.</b><br><button onclick="account()">حساب من و ثبت فروشگاه</button></section>');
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
              weekday: "long",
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
  if (f.id === "shop") el("shop-info").append(label);
  else (f.querySelector("button.on") || f.querySelector("details span")).before(label);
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
const weekDays = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];
function billingEditor(shop) {
  const expiry = shop.expires ? new Date(shop.expires) : null;
  return `<details class="shop-group" id="billing" open><summary>نوع همکاری و تسویه</summary>
    <div class="pair">
      <label>نوع همکاری<select name="mode">
        <option value="percent">درصدی</option>
        <option value="fixed" ${shop.mode === "fixed" ? "selected" : ""}>اشتراکی</option>
      </select></label>
      <label>درصد پس از ماه اول<select name="rate">
        ${Array.from({ length: 101 }, (_, n) =>
          `<option value="${n}" ${n === shop.rate ? "selected" : ""}>${iran.digits(n)}٪</option>`).join("")}
      </select></label>
      <label>اشتراک ماهانه (تومان)<input name="fee" type="number" min="0" max="1000000000" required value="${shop.fee ?? 0}"></label>
    </div>
    <div id="subscription-info">اشتراک از ماه اول محاسبه می‌شود.
      ${expiry ? `<p>پایان اشتراک ${iran.when(expiry)}${expiry - Date.now() < 259200000 ? " • نیاز به تمدید" : ""}</p>
        ${vendor ? "" : '<button type="button" onclick="renew()">تمدید ۳۰ روزه</button>'}` : ""}
    </div></details>`;
}
function setupBilling(form) {
  const { mode, rate, fee } = form.elements;
  mode.disabled = vendor;
  mode.onchange = () => {
    const fixed = mode.value === "fixed";
    rate.parentElement.hidden = fixed;
    rate.disabled = vendor || fixed;
    fee.parentElement.hidden = !fixed;
    fee.disabled = vendor || !fixed;
    el("subscription-info").hidden = !fixed;
  };
  mode.onchange();
}
function weeklyEditor(shop) {
  return `<fieldset class="week-editor"><legend>همهٔ ساعت‌ها به وقت ایران هستند</legend>
    <div class="pair">
      ${iran.field("start", "شروع معمول", "clock", shop.start)}
      ${iran.field("end", "پایان معمول", "clock", shop.end)}
    </div>
    <small>اگر هر دو ساعت خالی یا یکسان باشند، ساعت معمول شبانه‌روزی است. ساعت پایان زودتر از شروع، یعنی ادامه تا روز بعد. روز تعطیل از نیمه‌شب بسته است.</small>
    ${weekDays.map((name,i) => {
      const day = shop.week?.[i];
      const mode = day?.start ? "custom" : day || "usual";
      return `<div class="week-row">
        <label>${name}<select aria-label="وضعیت ${name}" onchange="this.parentElement.nextElementSibling.hidden = this.value !== 'custom'">
          ${[["usual","ساعت معمول"],["custom","ساعت ویژه"],["closed","تعطیل"],["all","شبانه‌روزی"]].map(([value,label]) =>
            `<option value="${value}" ${value === mode ? "selected" : ""}>${label}</option>`).join("")}
        </select></label>
        <div class="week-times" ${mode === "custom" ? "" : "hidden"}>
          ${iran.field("from"+i, "شروع", "clock", day?.start || shop.start, true)}
          ${iran.field("to"+i, "پایان", "clock", day?.end || shop.end, true)}
        </div></div>`;
    }).join("")}</fieldset>`;
}
function readWeek(form) {
  const week = [];
  for (const [i,row] of Array.from(form.querySelectorAll(".week-row")).entries()) {
    const mode = row.querySelector("select").value;
    if (mode === "custom") {
      const [start,end] = Array.from(row.querySelectorAll("input"), el => el.value);
      if (!start || !end || start === end) {
        el("shop-hours").open = true;
        alert("برای " + weekDays[i] + " دو ساعت متفاوت انتخاب کنید یا وضعیت را روی شبانه‌روزی بگذارید.");
        row.querySelector("button").focus();
        return null;
      }
      week.push({start,end});
    } else week.push(mode === "usual" ? null : mode);
  }
  return week;
}
function scheduleDetails(shop) {
  if (!shop.schedule) return "";
  const labels = shop.schedule.map(slots => {
    if (!slots.length) return "تعطیل";
    if (slots.length === 1 && slots[0][0] === "00:00" && slots[0][1] === "24:00") return "شبانه‌روزی";
    return slots.map(([a,b]) => iran.digits(esc(a) + " تا " + esc(b))).join("، ");
  });
  return `<details class="week-view"><summary>امروز، ${weekDays[shop.today]} • ${labels[shop.today]}</summary>
    <small>ساعت کاری به وقت ایران</small>
    ${labels.map((time,i) => `<div class="row" ${i === shop.today ? 'aria-current="date"' : ""}><span>${weekDays[i]}</span><span>${time}</span></div>`).join("")}
  </details>`;
}
function extraShop(f, x) {
  el("shop-info").querySelector("summary").insertAdjacentHTML(
    "afterend",
    '<label>شهر<select name="city">' +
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
      '</select></label><button type="button" id="storePin">ثبت موقعیت فعلی فروشگاه</button><small id="pinStatus"></small>',
  );
  el("shop-hours").insertAdjacentHTML("beforeend", weeklyEditor(x));
  el("shop-offer").insertAdjacentHTML("beforeend",
      '<div class="pair">' +
      '<label>درصد تخفیف کل منو<input type="number" min="0" max="90" name="discount" value="' +
      (x.discount || 0) +
      '"></label>' +
      iran.field("until", "پایان تخفیف به وقت ایران", "datetime", x.until) +
      '</div>',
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
  uploader(f, "عکس فروشگاه", (url) => (f.elements.image.value = url));

}
let extras = [];
function editExtras(f, x) {
  el("menu-editor").insertAdjacentHTML(
    "afterend",
    '<section id="extraEditor"><h3>افزودنی‌ها و اقلام جانبی</h3><small>قیمت هر واحد به تومان است. برای قلم رایگان صفر وارد کنید.</small><div id="extraRows"></div><button type="button" onclick="addExtra()">+ قلم جدید</button><button type="button" onclick="addExtra({name: &quot;قاشق و چنگال&quot;})">+ قاشق و چنگال</button><button type="button" onclick="addExtra({name: &quot;نان اضافه&quot;})">+ نان اضافه</button><button type="button" onclick="addExtra({name: &quot;پنیر اضافه&quot;})">＋ پنیر اضافه</button><button type="button" onclick="addExtra({name: &quot;سس اضافه&quot;})">＋ سس اضافه</button></section>',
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
      '<label>توضیحات برای فروشگاه (اختیاری)<textarea id="customerNote" maxlength="500" placeholder="مثلاً بدون پیاز، سس جدا باشد"></textarea></label></div>',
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
    s.items.map((x, i) => q[i] ? line(esc(x.name) + " × " + money(q[i]), money(x.price * q[i])) : "").join("") +
    line("جمع غذا", money(food)) +
    line("اقلام جانبی", money(extrasCost())) +
    line("ارسال", fee === null ? "انتخاب مقصد" : money(fee)) +
    (promo
      ? line("تخفیف و اعتبار", money(promo.discount + promo.credit))
      : "") +
    "<b>" +
    line("قابل پرداخت", fee === null ? "—" : money(total()) + " تومان") +
    "</b>";
}
function deliveryAddress(o) {
  return esc(o.address) + (o.addressDetails
    ? '<div style="white-space:pre-wrap;overflow-wrap:anywhere">توضیحات نشانی • ' + esc(o.addressDetails) + '</div>'
    : "");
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
    iran.when(o.at) +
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
        deliveryAddress(o)) +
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
          iran.when(x.at) +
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
      ["سهم فروشگاه", rest],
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
      history.replaceState(null, "", isDemo ? "/demo/" : "/");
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
  history.replaceState(null, "", isDemo ? "/demo/" : "/");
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

function normalizeFood(value) {
  return String(value || "").replaceAll("ي","ی").replaceAll("ك","ک").replace(/[\s‌-]+/g,"").toLowerCase();
}
function knownType(label) {
  return siteInfo.storeTypes.find(t => normalizeFood(t) === normalizeFood(label));
}
function typeOfStore(store) {
  return store.storeType || knownType(store.category) || "رستوران";
}
function matchesType(store, type) {
  const actual = typeOfStore(store);
  return type === actual || type === (knownType(store.category) || store.category) ||
    (type === "فست‌فود" && ["پیتزا","ساندویچ"].includes(actual));
}
function filterMeals(value) {
  const term = normalizeFood(value);
  let count = 0;
  for (const meal of app.querySelectorAll(".meal")) {
    meal.hidden = !normalizeFood(meal.querySelector("h3").textContent).includes(term);
    if (!meal.hidden) count++;
  }
  el("no-meals").hidden = !!count;
}
function typeIcon(type) {
  const paths = [
    "M2 3v6q0 3 3 3t3-3V3M5 3v18M20 3q-6 2-6 11h6m0-11v18",
    "M3 10a9 7 0 0 1 18 0ZM2 14l4-1 4 2 4-2 4 2 4-1M3 17h18q0 4-4 4H7q-4 0-4-4ZM9 7h.2M14 6h.2",
    "M3 4a18 18 0 0 1 17 17L3 21ZM3 8a14 14 0 0 1 13 13M7 14h.2M11 18h.2M6 18h.2",
    "M3 8h14v5a7 6 0 0 1-14 0ZM17 9h2a3 3 0 0 1 0 6h-2M2 21h18M7 2v3M12 2v3",
    "M3 20V10h18v10ZM3 14q3 4 6 0 3 4 6 0 3 4 6 0M12 10V7M12 2q-3 4 0 4t0-4",
    "M6 11q-3-1-1-4a7 7 0 0 1 14 0q2 3-1 4ZM7 11l5 11 5-11M10 15l4 2",
    "M2 11h20a10 9 0 0 1-20 0ZM8 21h8M8 3q-2 2 0 4M13 3q-2 2 0 4M18 3q-2 2 0 4",
    "M2 15L15 4l7 11ZM2 15v4h20v-4M10 15l3 3 3-3",
    "M5 19a4 4 0 0 1 0-7L14 4q6-4 8 3 0 2-2 4L11 20q-4 3-6-1ZM8 10l3 3M12 7l3 3M16 4l3 3",
  ];
  const path = paths[siteInfo.storeTypes.indexOf(type)];
  return path ? icon(path) : logo;
}
function typeSelector(shop = {}) {
  return '<label>نوع فعالیت<select name="storeType">' + siteInfo.storeTypes.map(type =>
    '<option ' + (type === typeOfStore(shop) ? "selected" : "") + '>' + esc(type) + '</option>').join("") + '</select></label>';
}
function registerStore() {
  const dialog = document.createElement("dialog");
  dialog.className = "backups";
  dialog.innerHTML = '<form><h2>ثبت فروشگاه در ' + esc(city) + '</h2><label>نام فروشگاه<input required name="name" maxlength="100"></label>' +
    typeSelector() + '<button class="on">ثبت درخواست</button><button type="button">انصراف</button></form>';
  const form = dialog.querySelector("form");
  form.querySelector('[type=button]').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  form.onsubmit = async event => {
    event.preventDefault();
    await api("register", { ...Object.fromEntries(new FormData(form)), city });
    dialog.close();
    account();
  };
  document.body.append(dialog);
  dialog.showModal();
}
function menuRowValue(row) {
  const read = key => row.querySelector('[data-item="' + key + '"]');
  return {
    name: read("name").value.trim(), price: read("price").valueAsNumber,
    size: read("size").value.trim(), combo: read("combo").value.trim(),
    image: read("image").value.trim(), sold: read("sold").checked,
  };
}
function addMenuRow(item = {}, after) {
  const rows = el("menu-rows");
  if (rows.children.length >= 100) return alert("حداکثر ۱۰۰ گزینه در هر منو مجاز است.");
  const row = document.createElement("div");
  row.className = "menu-row";
  row.innerHTML = `
    <div class="pair">
      <label>نام غذا<input data-item="name" maxlength="100" required placeholder="مثلاً پیتزا مخصوص"></label>
      <label>قیمت نهایی (تومان)<input data-item="price" type="number" min="1" max="1000000000" required></label>
      <label>سایز (اختیاری)<input data-item="size" maxlength="32" placeholder="بزرگ"></label>
      <label>ترکیب (اختیاری)<input data-item="combo" maxlength="80" placeholder="با نوشابه و سیب‌زمینی"></label>
    </div>
    <details><summary>عکس غذا</summary><label>نشانی تصویر<input data-item="image" dir="ltr"></label><span></span></details>
    <div class="row"><label><input data-item="sold" type="checkbox" style="width:auto"> ناموجود</label>
    <button type="button" data-copy>＋ سایز یا ترکیب جدید</button><button type="button" data-remove>حذف</button></div>`;
  for (const input of row.querySelectorAll("[data-item]")) {
    if (input.type === "checkbox") input.checked = !!item.sold;
    else input.value = item[input.dataset.item] ?? "";
  }
  uploader(row, "بارگذاری عکس غذا", url => row.querySelector('[data-item="image"]').value = url);
  row.querySelector("[data-copy]").onclick = () => {
    const copy = menuRowValue(row);
    addMenuRow({ ...copy, size: "", combo: "", sold: false }, row);
  };
  row.querySelector("[data-remove]").onclick = () => row.remove();
  if (after) {
    after.after(row);
    row.querySelector('[data-item="size"]').focus();
  } else rows.append(row);
}
function importMenu() {
  const input = el("bulk-menu");
  const lines = input.value.trim().split(/\n/).filter(x => x.trim());
  const rows = el("menu-rows");
  const empty = rows.children.length === 1 && !menuRowValue(rows.firstChild).name;
  if (lines.length + rows.children.length - Number(empty) > 100) return alert("حداکثر ۱۰۰ گزینه مجاز است.");
  if (empty && lines.length) rows.firstChild.remove();
  for (const line of lines) {
    const [name, price, image, sold, size, combo] = line.split("|").map(t => t.trim());
    addMenuRow({ name, price, image, sold: sold === "1", size, combo });
  }
  input.value = "";
}
function readMenu() {
  const rows = Array.from(el("menu-rows").children, menuRowValue);
  if (!rows.length) throw Error("حداقل یک غذا وارد کنید.");
  if (el("bulk-menu").value.trim()) throw Error("ابتدا «افزودن به منو» را بزنید.");
  const seen = new Set();
  for (const item of rows) {
    const key = JSON.stringify([item.name,item.size,item.combo]);
    if ((item.size || item.combo) && seen.has(key)) throw Error("سایز و ترکیب تکراری برای " + item.name);
    seen.add(key);
  }
  return rows;
}
function selectedNames() {
  return s.items.filter((_, i) => q[i]).map(item => item.name);
}
function menuChoices(items) {
  const groups = new Map();
  items.forEach((item, i) => {
    const name = item.baseName || item.name;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(i);
  });
  return Array.from(groups, ([name, indexes]) =>
    '<div class="meal"><h3>' + esc(name) + '</h3>' + indexes.map(i => {
      const item = items[i];
      const option = [item.size, item.combo].filter(Boolean).join(" • ");
      return `<div class="row meal-option">
        ${item.image ? pic(item.image) : ""}
        <div>${option ? '<b>' + esc(option) + '</b><br>' : indexes.length > 1 ? "ساده<br>" : ""}
          ${item.original > item.price ? "<del>" + money(item.original) + "</del> " : ""}
          ${money(item.price)} تومان
        </div>
        <div class="quantity" dir="ltr">
          <button aria-label="افزودن" ${item.sold ? "disabled" : ""} onclick="change(${i},1)">${item.sold ? "تمام شد" : "+"}</button>
          <span id="q${i}">۰</span>
          <button aria-label="کم کردن" onclick="change(${i},-1)">−</button>
        </div></div>`;
    }).join("") + '</div>').join("");
}
