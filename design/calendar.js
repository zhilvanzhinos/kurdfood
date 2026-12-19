// Represent a calendar day by noon UTC, independent of the browser's locale.
const iran = (() => {
  const zone = "Asia/Tehran";
  const day = 86400000;
  const format = (options, locale = "fa-IR-u-ca-persian") =>
    new Intl.DateTimeFormat(locale, { timeZone: zone, ...options });
  const calendar = format({year:"numeric", month:"numeric", day:"numeric"}, "en-US-u-ca-persian");
  const longDate = format({weekday:"long", day:"numeric", month:"long", year:"numeric"});
  function dateLabel(t) {
    const p = Object.fromEntries(longDate.formatToParts(t).map(part => [part.type,part.value]));
    return p.weekday + "، " + p.day + " " + p.month + " " + p.year;
  }
  const clock = format({hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
  const wall = format({year:"numeric", month:"numeric", day:"numeric",
    hour:"numeric", minute:"numeric", hourCycle:"h23"}, "en-US-u-ca-gregory");
  const parts = (formatter, time) => Object.fromEntries(formatter.formatToParts(time)
    .filter(p => p.type !== "literal").map(p => [p.type, Number(p.value)]));
  const digits = s => String(s).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);
  const pad = n => String(n).padStart(2, "0");
  const noon = p => Date.UTC(p.year, p.month - 1, p.day, 12);
  const localDay = t => noon(parts(wall, t));
  // Resolve Tehran wall time using the timezone rules for the selected date.
  function instant(anchor, hour, minute) {
    const target = anchor + ((hour - 12) * 60 + minute) * 60000;
    let guess = target;
    for (let i = 0; i < 4; i++) {
      const p = parts(wall, guess);
      const delta = target - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
      if (!delta) return guess;
      guess += delta;
    }
    throw Error("این ساعت در تاریخ انتخابی معتبر نیست.");
  }
  function monthStart(year, month) {
    // Find the first Persian day with Intl rather than a separate leap-year table.
    let low = Date.UTC(year + 621, 2, 15, 12), high = low + 375 * day;
    while (low < high) {
      const mid = low + Math.floor((high - low) / (2 * day)) * day;
      const p = parts(calendar, mid);
      if (p.year < year || (p.year === year && p.month < month)) low = mid + day;
      else high = mid;
    }
    return low;
  }
  function options(count, selected) {
    return Array.from({length:count}, (_, n) =>
      '<option value="' + pad(n) + '"' + (n === selected ? " selected" : "") + '>' + digits(pad(n)) + '</option>').join("");
  }
  function timeFields(h, m) {
    return '<div class="ir-time" dir="ltr"><select aria-label="ساعت">' +
      options(24,h) + '</select> : <select aria-label="دقیقه">' + options(60,m) + '</select></div>';
  }
  function display(kind, raw) {
    if (!raw) return kind === "clock" ? "انتخاب ساعت" : kind === "birth" ? "انتخاب تاریخ" : "انتخاب تاریخ و ساعت";
    if (kind === "clock") return digits(raw);
    if (kind === "birth") return dateLabel(Date.parse(raw + "T12:00:00Z"));
    return when(Number(raw));
  }
  function field(name, label, kind, value = "", required = false, locked = false) {
    const raw = value ? String(value) : "";
    return `<div class="ir-field"><span>${esc(label)}</span>
      <input type="hidden" name="${name}" value="${esc(raw)}" data-kind="${kind}" data-required="${required}">
      <button type="button" aria-haspopup="dialog" onclick="iran.pick(this)" ${locked ? "disabled" : ""}>${display(kind,raw)}</button></div>`;
  }
  function pick(button) {
    const input = button.previousElementSibling;
    const {kind, required} = input.dataset;
    const birth = kind === "birth", onlyTime = kind === "clock";
    const original = input.value;
    const now = Date.now(), today = localDay(now);
    let selected = !original || onlyTime ? today : birth ?
      Date.parse(original + "T12:00:00Z") : localDay(Number(original));
    const time = parts(wall, original && kind === "datetime" ? Number(original) : now);
    const [hour, minute] = onlyTime && original ? original.split(":").map(Number) : [time.hour, time.minute];
    const currentYear = parts(calendar, today).year;
    const min = currentYear - (birth ? 120 : 10), max = currentYear + (birth ? 0 : 20);
    const dialog = document.createElement("dialog");
    dialog.className = "ir-picker";
    dialog.dir = "rtl";
    dialog.setAttribute("aria-label", input.previousElementSibling.textContent);
    dialog.innerHTML = `<div class="row"><b>${esc(input.previousElementSibling.textContent)}</b>
      <button type="button" aria-label="بستن" data-close>×</button></div>
      ${onlyTime ? "" : `<div class="ir-month"><button aria-label="ماه قبل">→</button>
        <select aria-label="ماه"></select><select aria-label="سال"></select><button aria-label="ماه بعد">←</button></div>
        <div class="ir-days"></div><div class="ir-result" aria-live="polite"></div>`}
      ${birth ? "" : '<small>ساعت ایران • ۲۴ ساعته</small>' + timeFields(hour, minute)}
      <div class="ir-actions"><button class="on">تأیید</button>
      ${onlyTime ? "" : '<button data-today>امروز</button>'}
      ${required === "true" ? "" : '<button data-reset>پاک کردن</button>'}</div>`;
    document.body.append(dialog);
    dialog.onclose = () => dialog.remove();
    const get = selector => dialog.querySelector(selector);
    get("[data-close]").onclick = () => dialog.close();
    if (!onlyTime) {
      const [prev, month, year, next] = get(".ir-month").children;
      const names = "فروردین اردیبهشت خرداد تیر مرداد شهریور مهر آبان آذر دی بهمن اسفند".split(" ");
      names.forEach((name, i) => month.add(new Option(name, i + 1)));
      for (let y = max; y >= min; y--) year.add(new Option(digits(y), y));
      function changeMonth(anchor) {
        const first = anchor - (parts(calendar,anchor).day - 1) * day;
        const candidate = first + (parts(calendar,selected).day - 1) * day;
        selected = parts(calendar,candidate).month === parts(calendar,first).month
          ? candidate : candidate - parts(calendar,candidate).day * day;
        if (birth && selected > today) selected = today;
        draw(selected);
      }
      function draw(anchor) {
        const p = parts(calendar, anchor);
        const first = anchor - (p.day - 1) * day;
        month.value = p.month;
        year.value = p.year;
        const grid = get(".ir-days");
        grid.innerHTML = "ش ی د س چ پ ج".split(" ").map(d => "<small>" + d + "</small>").join("");
        for (let i = 0; i < (new Date(first).getUTCDay() + 1) % 7; i++) grid.append(document.createElement("span"));
        let t = first;
        for (; parts(calendar,t).month === p.month; t += day) {
          const value = t, cell = document.createElement("button");
          cell.textContent = digits((t - first) / day + 1);
          cell.setAttribute("aria-label", dateLabel(t));
          cell.setAttribute("aria-pressed", t === selected);
          if (t === today) cell.setAttribute("aria-current","date");
          cell.disabled = birth && t > today;
          cell.onclick = () => { selected = value; draw(value); };
          grid.append(cell);
        }
        prev.disabled = p.year === min && p.month === 1;
        next.disabled = p.year === max && p.month === 12;
        prev.onclick = () => changeMonth(first - day);
        next.onclick = () => changeMonth(t);
        get(".ir-result").textContent = dateLabel(selected);
      }
      year.onchange = month.onchange = () => changeMonth(monthStart(+year.value, +month.value));
      get("[data-today]").onclick = () => { selected = today; draw(today); };
      draw(selected);
    }
    function commit(value) {
      input.value = value;
      button.textContent = display(kind, value);
      dialog.close();
    }
    get(".on").onclick = () => {
      if (birth) return commit(new Date(selected).toISOString().slice(0,10));
      const [h,m] = dialog.querySelectorAll(".ir-time select");
      commit(onlyTime ? h.value + ":" + m.value : instant(selected, +h.value, +m.value));
    };
    if (get("[data-reset]")) get("[data-reset]").onclick = () => commit("");
    dialog.showModal();
  }
  const when = t => dateLabel(new Date(t)) + " • " + clock.format(new Date(t));
  return { field, pick, digits, when, date: t => dateLabel(new Date(t)), clock: t => clock.format(new Date(t)) };
})();
