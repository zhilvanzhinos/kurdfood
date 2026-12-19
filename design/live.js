const banner = el("network");
let retryLanding = false,
  busy = false,
  promptInstall;
function connectionError() {
  retryLanding = true;
  banner.hidden = false;
  banner.textContent =
    "اتصال برقرار نشد. تلاش دوباره به‌صورت خودکار انجام می‌شود.";
}
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  promptInstall = event;
  el("installApp").hidden = false;
});
el("installApp").onclick = async () => {
  const event = promptInstall;
  promptInstall = null;
  el("installApp").hidden = true;
  await event?.prompt();
};
if (!isDemo && "serviceWorker" in navigator)
  navigator.serviceWorker
    .register("/sw.js", { updateViaCache: "none" })
    .catch(console.warn);
const different = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
let nextCheck = 0,
  upgrade = false;
async function syncLive() {
  if (document.hidden || busy) return;
  busy = true;
  try {
    if (retryLanding) {
      await landing();
      retryLanding = false;
    }
    if (Date.now() > nextCheck) {
      const r = await fetch("/version", {
        signal: AbortSignal.timeout?.(8000),
      });
      if (!r.ok) throw Error();
      const version = await r.text();
      upgrade =
        /^\d+\.\d+\.\d+$/.test(version) &&
        version !== document.querySelector("meta[name=release]").content;
      nextCheck = Date.now() + 60000;
    }
    const mine = el("myOrders"),
      panel = el("panel")?.firstChild,
      grid = el("grid"),
      state = el("state"),
      identity = token;
    if (mine && token) {
      const result = await api("me", { since: me.orderRevision });
      if (result.unchanged) {
        banner.hidden = true;
        return;
      }
      if (mine.isConnected && identity === token) {
        me.orderRevision = result.orderRevision;
        if (different(me.orders, result.orders)) {
          me.orders = result.orders;
          mine.innerHTML = customerRows();
        }
      }
    } else if (panel?.liveOrders) {
      const old = data,
        d = await api(vendor ? "vendor" : "admin", {
          key,
          since: old.orderRevision,
        });
      if (d.unchanged) {
        banner.hidden = true;
        return;
      }
      if (
        panel.isConnected &&
        old === data &&
        identity === token &&
        !el("panel").querySelector("input:focus,select:focus,textarea:focus")
      ) {
        data.orderRevision = d.orderRevision;
        if (!different(d.orders, data.orders)) {
          banner.hidden = true;
          return;
        }
        const ring =
          vendor && d.orders[0] && d.orders[0].id !== data.orders[0]?.id;
        data.orders = d.orders;
        paintPanel();
        dashboard(vendor);
        if (ring && context) {
          const osc = context.createOscillator();
          osc.connect(context.destination);
          osc.start();
          osc.stop(context.currentTime + 0.4);
        }
      }
    } else if (grid) {
      if (
        upgrade &&
        !location.search &&
        !el("query").value &&
        !el("code").value &&
        !document.querySelector(
          "dialog[open],input:focus,textarea:focus,select:focus",
        ) &&
        !category &&
        !el("sort").value &&
        navigator.onLine
      ) {
        location.reload();
        return;
      }
      if (state?.dataset.tracked && state.dataset.tracked === el("code").value)
        await track();
      if (grid.isConnected) {
        const rows = await api("menu");
        if (grid.isConnected && different(rows, shops)) {
          shops = rows;
          show();
        }
      }
    }
    banner.hidden = navigator.onLine;
  } catch {
    banner.hidden = false;
    banner.textContent = "به‌روزرسانی انجام نشد. در حال تلاش دوباره…";
  } finally {
    busy = false;
  }
}
window.addEventListener("offline", () => {
  banner.hidden = false;
  banner.textContent = "آفلاین هستید. ثبت سفارش به اینترنت نیاز دارد.";
});
window.addEventListener("online", () => {
  nextCheck = 0;
  syncLive();
});
document.addEventListener("visibilitychange", syncLive);
setInterval(syncLive, 8000);
