// Exitweft side panel: follows the active tab on Phoenix or Pacifica.
// Only the tab's URL is read (to find the venue and market); never page content.
const SYMBOL = /^[A-Za-z0-9][A-Za-z0-9-]{0,15}$/;

function marketFromUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  const pick = (value) => {
    const symbol = String(value || "").replace(/-?PERP$/i, "").replace(/-USD[CT]?$/i, "");
    return SYMBOL.test(symbol) ? symbol : null;
  };
  if (host === "phoenix.trade") {
    const i = parts.findIndex((p) => p === "markets" || p === "trade");
    const symbol = pick(i >= 0 ? parts[i + 1] : url.searchParams.get("market"));
    return { venue: "phoenix", symbol };
  }
  if (host === "app.pacifica.fi" || host === "pacifica.fi") {
    const i = parts.findIndex((p) => p === "trade");
    const symbol = pick((i >= 0 ? parts[i + 1] : null) || url.searchParams.get("symbol"));
    return { venue: "pacifica", symbol };
  }
  return null;
}

// Same fragment format as the web app's shareable links (#r=...).
function shareHash(venue, symbol) {
  const json = JSON.stringify({ v: 1, venue, symbol });
  const b64 = btoa(json).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return "#r=" + b64;
}

async function syncPanel(tabId, url) {
  const market = url ? marketFromUrl(url) : null;
  const path = market?.symbol ? "index.html" + shareHash(market.venue, market.symbol) : "index.html";
  try {
    await chrome.sidePanel.setOptions({ tabId, path, enabled: true });
  } catch {}
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === "complete") syncPanel(tabId, tab.url);
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    syncPanel(tabId, tab.url);
  } catch {}
});
