import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AlertTriangle,
  ArrowDownToLine,
  BookOpen,
  Check,
  CircleHelp,
  ExternalLink,
  FileUp,
  Info,
  Link2,
  Layers,
  LoaderCircle,
  Play,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import {
  compareReductions,
  createReceipt,
  defaultInput,
  ENGINE_VERSION,
  isStale,
  isVenueSymbol,
  LIVE_SOURCES,
  MARKETS,
  VENUE_NAMES,
  rehearse,
  syntheticBook,
  verifyReceipt,
} from "./engine.js";
import { fetchBook, fetchMarkets, fetchPositions } from "./api.js";
import { fetchPhoenixBook, fetchPhoenixMarkets, verifyPhoenixMarketOnchain } from "./phoenix.js";
import { VenuePanel, VenueSummary } from "./VenuePanel.jsx";
import { CapacityMonitor } from "./CapacityMonitor.jsx";
import { WalletCheck } from "./WalletCheck.jsx";
import { CompareVenues } from "./CompareVenues.jsx";
import { decodeShare, encodeShare } from "./share.js";
import {
  Badge,
  Button,
  Card,
  cn,
  Label,
  SectionTitle,
  Stat,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "./ui.jsx";
import LiquidMetalShader from "@/components/ui/liquid-metal-shader";
import { CoverageNumber, usePathTween, WeftGauge } from "./motion.jsx";
import { breakingPoint, largestFullSlice } from "./analysis.js";
import "./app.css";

// Sub-dollar values keep 4 significant digits so long-tail prices stay distinct.
const money = (n, digits = 0) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    ...(n !== 0 && Math.abs(n) < 1
      ? { maximumSignificantDigits: 4 }
      : { maximumFractionDigits: digits }),
  }).format(n);
const num = (n, digits = Math.abs(n) > 0 && Math.abs(n) < 0.01 ? 8 : 2) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(n);
const pct = (n) => `${num(n, 1)}%`;
const niceStep = (x) => {
  const p = 10 ** Math.floor(Math.log10(x));
  const f = x / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
};
// Maintenance ratio (%) from venue rules: share of initial margin / max leverage.
const venueMaintenancePct = (v) => ((v.maintenanceFactor ?? 0.5) * 100) / v.maxLeverage;
const fetchVenueBook = (exchange, symbol, account) =>
  exchange === "phoenix" ? fetchPhoenixBook(symbol) : fetchBook(symbol, undefined, account);

const kfmt = (n) => (Math.abs(n) >= 1000 ? `${num(n / 1000, 1)}k` : num(n, 0));
const storageKey = "exitweft.rehearsals.v1";
// Running inside the Chrome extension's side panel (compact layout).
const IN_EXTENSION = typeof window !== "undefined" && window.location.protocol === "chrome-extension:";

const C = {
  signal: "#c2f25f",
  amber: "#f4b860",
  danger: "#ff7a6b",
  faint: "#868c96",
  panel: "#0e1013",
};

function Modal({ title, children, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    // Remember the trigger and return focus to it when the dialog unmounts.
    const opener = document.activeElement;
    ref.current.showModal();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-panel/95 px-6 py-5 backdrop-blur">
        <h2 id="dialog-title" className="text-lg font-semibold">
          {title}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Close dialog"
        >
          <X />
        </Button>
      </div>
      <div className="space-y-4 px-6 py-5 text-sm leading-relaxed text-muted">
        {children}
      </div>
    </dialog>
  );
}

function Field({
  label,
  value,
  onChange,
  suffix,
  min = 0,
  max = 1e9,
  step = "any",
  id,
  disabled = false,
}) {
  return (
    <label className="field grid gap-1.5" htmlFor={id}>
      <Label>{label}</Label>
      <span className="relative block">
        <input
          id={id}
          type="number"
          className="control pr-14"
          value={value}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          required
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-[11px] text-muted">
          {suffix}
        </span>
      </span>
    </label>
  );
}

function RangeField({ id, label, value, display, min, max, step, onChange, extents, disabled }) {
  const progress = ((Number(value) - min) / (max - min)) * 100;
  return (
    <label className="range-field grid gap-2" htmlFor={id}>
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium text-muted">{label}</span>
        <strong className="font-mono text-sm font-medium text-fg tabular">
          {display}
        </strong>
      </span>
      <input
        id={id}
        type="range"
        className="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        style={{ "--progress": `${progress}%` }}
      />
      <span className="flex justify-between font-mono text-[11px] text-faint">
        <span>{extents[0]}</span>
        <span>{extents[1]}</span>
      </span>
    </label>
  );
}

function DepthChart({ result, input, book }) {
  const chartRef = useRef(null);
  const [chartWidth, setChartWidth] = useState(720);
  const small = chartWidth < 560;
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width < 1) return;
      setChartWidth(
        Math.max(240, Math.min(760, Math.floor(entry.contentRect.width))),
      );
    });
    observer.observe(chartRef.current.parentElement);
    return () => observer.disconnect();
  }, []);
  const { levels, exit } = result;
  const stressMark = result.stressMid ?? result.stressMark;
  const raw = input.side === "long" ? book.bids : book.asks;
  const total = raw.reduce((s, l) => s + l.size, 0);
  const rawMax = Math.max(total, exit.requested, 1) * 1.08;
  const tickStep = niceStep(rawMax / 4);
  const maxY = Math.ceil(rawMax / tickStep) * tickStep;
  const ticks = Array.from(
    { length: Math.round(maxY / tickStep) + 1 },
    (_, i) => i * tickStep,
  );
  const xMax =
    Math.max(
      ...levels.map((l) => Math.abs(l.price / stressMark - 1) * 10000),
      1,
    ) * 1.08;
  const W = chartWidth;
  const H = small ? 250 : 290;
  const left = small ? 44 : 56,
    top = 20,
    width = W - left - 16,
    height = small ? 180 : 214,
    bottom = top + height;
  const x = (l) =>
    left + ((Math.abs(l.price / stressMark - 1) * 10000) / xMax) * width;
  const y = (q) => bottom - (q / maxY) * height;
  const path = (items, close = true) => {
    let cumulative = 0,
      d = `M ${left} ${bottom}`;
    items.forEach((l, i) => {
      const px = x(levels[i]);
      d += ` H ${px} V ${y((cumulative += l.size))}`;
    });
    return close ? d + ` H ${left + width} V ${bottom} Z` : d + ` H ${left + width}`;
  };
  const limitX = Math.min(
    left + width,
    left + (input.slippageBps / xMax) * width,
  );
  const reqY = y(exit.requested);
  const retainedArea = usePathTween(path(levels));
  const retainedLine = usePathTween(path(levels, false));
  return (
    <svg
      ref={chartRef}
      className="depth-chart block h-auto w-full"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Cumulative visible exit depth. Requested ${num(exit.requested)} ${input.symbol}; fillable ${num(exit.filled)} ${input.symbol} after ${input.removedPct}% liquidity removal.`}
    >
      <defs>
        {/* Weft weave: horizontal threads with alternating over/under warp ticks */}
        <pattern id="hatch" patternUnits="userSpaceOnUse" width="12" height="12">
          {/* weft over warp, then warp over weft: a basket weave */}
          <rect x="0" y="2" width="5" height="2" fill="#fff" fillOpacity=".14" />
          <rect x="7" y="2" width="5" height="2" fill="#fff" fillOpacity=".05" />
          <rect x="0" y="8" width="5" height="2" fill="#fff" fillOpacity=".05" />
          <rect x="7" y="8" width="5" height="2" fill="#fff" fillOpacity=".14" />
          <rect x="5" y="0" width="2" height="6" fill="#fff" fillOpacity=".05" />
          <rect x="5" y="6" width="2" height="6" fill="#fff" fillOpacity=".14" />
          <rect x="11" y="0" width="1" height="6" fill="#fff" fillOpacity=".14" />
          <rect x="11" y="6" width="1" height="6" fill="#fff" fillOpacity=".05" />
        </pattern>
        <linearGradient id="retained" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={C.signal} stopOpacity=".32" />
          <stop offset="1" stopColor={C.signal} stopOpacity=".02" />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line
            x1={left}
            x2={left + width}
            y1={y(t)}
            y2={y(t)}
            className="chart-grid"
          />
          <text
            x={left - 10}
            y={y(t) + 4}
            textAnchor="end"
            className="chart-label"
          >
            {kfmt(t)}
          </text>
        </g>
      ))}
      <path
        d={path(raw)}
        className="depth-original"
        fill="url(#hatch)"
        stroke="#4a5059"
        strokeWidth="1.2"
        strokeDasharray="3 4"
      />
      <path d={retainedArea} fill="url(#retained)" stroke="none" />
      <path
        d={retainedLine}
        fill="none"
        stroke={C.signal}
        strokeWidth="2"
        strokeLinejoin="round"
        style={{ filter: "drop-shadow(0 0 6px rgb(194 242 95 / .35))" }}
      />
      {input.slippageBps < xMax && (
        <g>
          <line
            x1={limitX}
            x2={limitX}
            y1={top}
            y2={bottom}
            stroke={C.danger}
            strokeOpacity=".8"
            strokeDasharray="2 4"
          />
          <text x={limitX + 6} y={top + 10} className="chart-label" fill={C.danger} style={{ fill: C.danger }}>
            {input.slippageBps} bps
          </text>
        </g>
      )}
      <line
        x1={left}
        x2={left + width}
        y1={reqY}
        y2={reqY}
        stroke={C.amber}
        strokeWidth="1.2"
        strokeDasharray="6 5"
      />
      <rect
        x={left + width - 132}
        y={Math.max(0, reqY - 24)}
        width="132"
        height="19"
        rx="5"
        fill={C.panel}
        stroke={C.amber}
        strokeOpacity=".35"
      />
      <text
        x={left + width - 8}
        y={Math.max(14, reqY - 10.5)}
        textAnchor="end"
        className="chart-label"
        style={{ fill: C.amber }}
      >
        Requested {num(exit.requested, 1)}
      </text>
      {[0, 1, 2, 3, 4].map((i) => (
        <text
          key={i}
          x={left + (width * i) / 4}
          y={bottom + 22}
          textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
          className="chart-label"
        >
          {num((xMax * i) / 4, 1)}
        </text>
      ))}
      <text x={left} y="12" className="chart-label">
        {input.symbol} cumulative
      </text>
      <text
        x={left + width / 2}
        y={H - 6}
        textAnchor="middle"
        className="chart-label"
      >
        {small
          ? "Distance from stressed mid · bps"
          : "Distance from stressed midpoint · bps"}
      </text>
    </svg>
  );
}

// Oversized, low-opacity rendering of the woven exit mark beside the hero.
function HeroWeft() {
  return (
    <svg
      className="hero-weft rise pointer-events-none hidden h-36 w-36 shrink-0 md:block lg:h-44 lg:w-44"
      viewBox="0 0 40 40"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="hero-weft-fade" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#c2f25f" stopOpacity=".34" />
          <stop offset="1" stopColor="#c2f25f" stopOpacity=".06" />
        </linearGradient>
      </defs>
      <path
        fill="url(#hero-weft-fade)"
        d="M4 6h5v28H4zm10 0h5v11h-5zm0 17h5v11h-5zm10 0h5v11h-5zm0-17h5v7h-5z"
      />
      <path fill="#c2f25f" fillOpacity=".55" d="M26 17h6v-5l8 8-8 8v-5h-6z" />
      <path fill="#c2f25f" fillOpacity=".08" d="M0 19.5h26v2H0z" />
    </svg>
  );
}

function BrandMark({ size = 26 }) {
  return <img src="/mark.svg" alt="" width={size} height={size} />;
}

function App() {
  const [input, setInput] = useState(defaultInput);
  const [book, setBook] = useState(() => syntheticBook());
  const [tab, setTab] = useState("rehearsal");
  const [modal, setModal] = useState(null);
  const [notice, setNotice] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exchange, setExchange] = useState("pacifica");
  const [phoenixMarkets, setPhoenixMarkets] = useState([]);
  const [onchainBook, setOnchainBook] = useState(null);
  const [markets, setMarkets] = useState(MARKETS);
  useEffect(() => {
    const controller = new AbortController();
    fetchMarkets(controller.signal)
      .then((list) => list.length && setMarkets([...new Set([...MARKETS, ...list])]))
      .catch(() => {});
    fetchPhoenixMarkets(controller.signal)
      .then((list) => list.length && setPhoenixMarkets(list))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const [saved, setSaved] = useState(() => {
    try {
      const s = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(s) ? s.slice(0, 8) : [];
    } catch {
      return [];
    }
  });
  const [now, setNow] = useState(Date.now());
  const [replay, setReplay] = useState(null);
  const [replayVersion, setReplayVersion] = useState(null);
  const [importedBook, setImportedBook] = useState(false);
  const [saving, setSaving] = useState(false);
  const [positionExpanded, setPositionExpanded] = useState(false);
  const [venueExpanded, setVenueExpanded] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [address, setAddress] = useState("");
  const [positions, setPositions] = useState(null);
  const [positionLoading, setPositionLoading] = useState(false);
  const fileRef = useRef();
  const requestRef = useRef(0);
  const accountRef = useRef(null);
  const positionsAddressRef = useRef("");
  const positionRequestRef = useRef(0);
  const pullTimerRef = useRef(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => () => window.clearInterval(pullTimerRef.current), []);
  const analysis = useMemo(() => {
    try {
      if ((input.riskMode === "venue" && !book.venue) || (loading && book.symbol !== input.symbol))
        return loading
          ? {
              pending: true,
              error:
                "Loading the book, mark price, market rules and account fee together.",
            }
          : {
              unavailable: true,
              error:
                "A complete venue snapshot is required for this imported position. Retry Refresh live, or return to a clearly labeled fixture.",
            };
      const version = replay ? replayVersion : ENGINE_VERSION;
      return {
        result: rehearse(input, book, version),
        comparisons: compareReductions(input, book, version),
        maxSlice: largestFullSlice(input, book, version),
        breakPoint: breakingPoint(input, book, version),
      };
    } catch (e) {
      return { error: e.message };
    }
  }, [input, book, loading, replay, replayVersion]);
  const result = analysis.result;
  const stale = isStale(book, now);
  const needsRefresh = stale || (importedBook && LIVE_SOURCES.includes(book.source));
  const venueName = VENUE_NAMES[exchange];
  // Phoenix markets are Solana accounts: read the market account over RPC,
  // require the pinned Phoenix program as owner and decode its header to check
  // the market, lot size and taker fee this rehearsal uses.
  useEffect(() => {
    setOnchainBook(null);
    if (book.source !== "phoenix" || !book.venue?.marketPubkey) return;
    let cancelled = false;
    setOnchainBook({ status: "checking" });
    verifyPhoenixMarketOnchain(book.venue)
      .then((r) => !cancelled && setOnchainBook({ status: r.ok ? "verified" : "mismatch", ...r }))
      .catch(() => !cancelled && setOnchainBook({ status: "unavailable" }));
    return () => {
      cancelled = true;
    };
  }, [book.source, book.venue]);
  const changed = (key, value) => {
    setInput((old) => ({ ...old, [key]: value }));
    setReplay(null);
  };
  const numeric = (key, value) =>
    changed(key, value === "" ? "" : Number(value));
  const tell = (message, error = false) => setNotice({ message, error });
  const closeModal = () => {
    positionRequestRef.current++;
    setPositionLoading(false);
    setModal(null);
  };
  const setMarket = (symbol) => {
    requestRef.current++;
    positionRequestRef.current++;
    setPositionLoading(false);
    setLoading(false);
    accountRef.current = null;
    setImportedBook(false);
    setReplay(null);
    setNotice(null);
    if (exchange === "pacifica" && MARKETS.includes(symbol)) {
      setBook(syntheticBook(symbol));
      setInput(defaultInput(symbol));
      return;
    }
    loadLiveMarket(symbol);
  };

  const switchExchange = (next) => {
    if (next === exchange) return;
    setExchange(next);
    requestRef.current++;
    positionRequestRef.current++;
    setPositionLoading(false);
    accountRef.current = null;
    setImportedBook(false);
    setReplay(null);
    setNotice(null);
    const list = next === "phoenix" ? phoenixMarkets : markets;
    const symbol = list.includes(input.symbol) ? input.symbol : "SOL";
    if (next === "pacifica" && MARKETS.includes(symbol)) {
      setLoading(false);
      setBook(syntheticBook(symbol));
      setInput(defaultInput(symbol));
      return;
    }
    loadLiveMarket(symbol, next);
  };

  // Markets without a fixture start from live venue data: a ~$50k sample at the
  // live mark (8x), which the trader then replaces with their own position.
  async function loadLiveMarket(symbol, venue = exchange, overrides = null) {
    const id = ++requestRef.current;
    setLoading(true);
    setInput((current) => ({ ...current, symbol, riskMode: "venue", venuePosition: null }));
    try {
      const next = await fetchVenueBook(venue, symbol);
      if (id !== requestRef.current) return;
      const mark = Number(Number(next.venue.mark).toPrecision(6));
      setBook(next);
      setInput({
        ...defaultInput(symbol, mark),
        riskMode: "venue",
        feeBps: next.venue.feeBps,
        maintenancePct: venueMaintenancePct(next.venue),
        collateralPolicy: "proportional",
        ...(overrides || {}),
      });
      if (overrides && IN_EXTENSION && Object.keys(overrides).length === 0) {
        tell(`Following your tab: live ${VENUE_NAMES[venue]} ${symbol}-PERP. Enter your own size, entry and collateral to rehearse your position.`);
        return;
      }
      if (overrides) {
        tell(`Shared rehearsal opened on live ${VENUE_NAMES[venue]} ${symbol}-PERP data. The position and stress settings came from the link; review them before relying on the result.`);
        return;
      }
      tell(
        `${VENUE_NAMES[venue]} ${symbol}-PERP live snapshot loaded. The sample position starts at the ${money(mark, mark < 1 ? 6 : 2)} mark; enter your own size, entry and collateral.`,
      );
    } catch (e) {
      if (id !== requestRef.current) return;
      setBook(syntheticBook("SOL"));
      setInput(defaultInput("SOL"));
      tell(`${e.message} ${symbol} could not load from ${VENUE_NAMES[venue]}, so the SOL fixture is shown instead.`, true);
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }
  // Open a shared rehearsal link (#r=...) once on load, then clear the fragment.
  const openSharedRef = useRef(null);
  openSharedRef.current = () => {
    const shared = decodeShare(window.location.hash);
    if (!shared) return;
    setTab("rehearsal");
    setExchange(shared.venue);
    accountRef.current = null;
    setImportedBook(false);
    setReplay(null);
    loadLiveMarket(shared.symbol, shared.venue, shared.overrides);
    try {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch {}
  };
  useEffect(() => {
    // On load, and whenever the fragment changes (e.g. the browser extension).
    const open = () => openSharedRef.current();
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  async function copyShareLink() {
    const url = encodeShare({
      venue: book.source !== "synthetic" ? book.source : exchange,
      input,
      base: window.location.origin + window.location.pathname,
    });
    try {
      await navigator.clipboard.writeText(url);
      tell("Share link copied. It holds the venue, market, position and stress settings; no wallet address. Whoever opens it sees live data at that moment.");
    } catch {
      window.prompt("Copy this share link:", url);
    }
  }
  const fixture = () => {
    requestRef.current++;
    positionRequestRef.current++;
    setPositionLoading(false);
    setLoading(false);
    setExchange("pacifica");
    const fixtureSymbol = MARKETS.includes(input.symbol) ? input.symbol : "SOL";
    setBook(syntheticBook(fixtureSymbol));
    accountRef.current = null;
    setImportedBook(false);
    setInput(defaultInput(fixtureSymbol));
    setReplay(null);
    tell(
      fixtureSymbol === input.symbol
        ? "Synthetic scenario loaded. No live market prices are shown."
        : `${input.symbol} has no offline fixture; the labeled SOL fixture is shown. No live market prices are shown.`,
    );
  };

  function playLiquidityPull() {
    if (pulling || !result) return;
    window.clearInterval(pullTimerRef.current);
    setReplay(null);
    setPulling(true);
    const stages = [0, 15, 30, 45, 65];
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setInput((current) => ({ ...current, removedPct: 65 }));
      setPulling(false);
      return;
    }
    setInput((current) => ({ ...current, removedPct: stages[0] }));
    let index = 1;
    pullTimerRef.current = window.setInterval(() => {
      const next = stages[index];
      setInput((current) => ({ ...current, removedPct: next }));
      index += 1;
      if (index >= stages.length) {
        window.clearInterval(pullTimerRef.current);
        setPulling(false);
      }
    }, 230);
  }

  async function refresh(symbol = input.symbol) {
    const id = ++requestRef.current;
    const sample = MARKETS.includes(symbol) ? defaultInput(symbol) : null;
    const pristine =
      !!sample &&
      !accountRef.current &&
      !input.venuePosition &&
      input.symbol === symbol &&
      ["quantity", "entry", "collateral"].every((k) => input[k] === sample[k]);
    setLoading(true);
    setNotice(null);
    try {
      const next = await fetchVenueBook(exchange, symbol, accountRef.current);
      if (id !== requestRef.current) return;
      setBook(next);
      const liveMark = pristine ? Number(Number(next.venue?.mark).toPrecision(6)) : NaN;
      const rebase = Number.isFinite(liveMark) && liveMark > 0;
      setInput((current) =>
        current.symbol !== symbol
          ? current
          : {
              ...current,
              ...(rebase &&
              !current.venuePosition &&
              ["quantity", "entry", "collateral"].every((k) => current[k] === sample[k])
                ? {
                    entry: liveMark,
                    collateral: Math.round(((current.quantity * liveMark) / 8) * 100) / 100,
                  }
                : {}),
              riskMode: current.riskMode === "custom" ? "custom" : "venue",
              feeBps:
                current.riskMode === "custom"
                  ? current.feeBps
                  : next.venue.feeBps,
              maintenancePct:
                current.riskMode === "custom"
                  ? current.maintenancePct
                  : venueMaintenancePct(next.venue),
              collateralPolicy:
                current.riskMode === "scenario"
                  ? "proportional"
                  : current.collateralPolicy,
            },
      );
      setImportedBook(false);
      setReplay(null);
      tell(
        rebase
          ? `Public venue snapshot loaded. Position inputs remain yours to review. Sample re-centered on the ${money(liveMark, 2)} mark.`
          : "Public venue snapshot loaded. Position inputs remain yours to review.",
      );
      return true;
    } catch (e) {
      if (id === requestRef.current)
        tell(`${e.message} Your previous snapshot is still displayed.`, true);
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }

  async function save(download = false) {
    if (!result || saving) return;
    setSaving(true);
    try {
      const receipt = await createReceipt(input, book, Date.now());
      if (download) {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(receipt, null, 2)], {
            type: "application/json",
          }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = `exitweft-${input.symbol.toLowerCase()}-${receipt.sha256.slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        tell(
          "Rehearsal exported. It contains your position inputs and the full visible book.",
        );
      } else {
        const next = [receipt, ...saved].slice(0, 8);
        localStorage.setItem(storageKey, JSON.stringify(next));
        setSaved(next);
        tell(
          "Rehearsal saved on this device. You can replay it in Saved rehearsals.",
        );
      }
    } catch (e) {
      tell(e.message, true);
    } finally {
      setSaving(false);
    }
  }

  async function loadReceipt(receipt) {
    const request = ++requestRef.current;
    positionRequestRef.current++;
    setPositionLoading(false);
    setLoading(false);
    try {
      const verified = await verifyReceipt(receipt);
      if (request !== requestRef.current) return;
      setLoading(false);
      setBook(verified.book);
      accountRef.current = null;
      setImportedBook(true);
      setInput(verified.input);
      setReplay(verified.sha256);
      setReplayVersion(verified.engine);
      setTab("rehearsal");
      tell(
        "Integrity verified and results recomputed. This is a historical replay, not a fresh quote.",
      );
    } catch (e) {
      if (request === requestRef.current) tell(e.message, true);
    }
  }

  async function importReceipt(file) {
    if (!file) return;
    if (file.size > 100000) {
      tell("Rehearsal files must be smaller than 100 KB.", true);
      return;
    }
    try {
      await loadReceipt(JSON.parse(await file.text()));
    } catch {
      tell("This file is not valid rehearsal JSON.", true);
    }
  }

  async function importPositions(e) {
    e.preventDefault();
    const request = ++positionRequestRef.current;
    const lookup = address.trim();
    setPositionLoading(true);
    setPositions(null);
    setNotice(null);
    try {
      const found = await fetchPositions(lookup);
      if (request !== positionRequestRef.current) return;
      positionsAddressRef.current = lookup;
      setPositions(found);
    } catch (e) {
      if (request === positionRequestRef.current) tell(e.message, true);
    } finally {
      if (request === positionRequestRef.current) setPositionLoading(false);
    }
  }

  async function choosePosition(position, keepScenario = false) {
    setModal(null);
    setPositionLoading(false);
    setInput((current) => ({
      ...defaultInput(position.symbol),
      ...(keepScenario
        ? {
            shockPct: current.shockPct,
            removedPct: current.removedPct,
            closePct: current.closePct,
            slippageBps: current.slippageBps,
            targetPct: current.targetPct,
            fundingHours: current.fundingHours,
          }
        : {}),
      symbol: position.symbol,
      side: position.side,
      quantity: position.quantity,
      entry: position.entry,
      collateral: position.collateral,
      feeBps: position.accountFeeBps,
      riskMode: "venue",
      collateralPolicy: "proportional",
      venuePosition: {
        symbol: position.symbol,
        side: position.side,
        quantity: position.quantity,
        entry: position.entry,
        collateral: position.collateral,
        fundingPaid: position.funding,
        liquidationPrice: position.liquidationPrice,
        capturedAt: position.capturedAt,
      },
    }));
    setExchange("pacifica");
    if (MARKETS.includes(position.symbol)) setBook(syntheticBook(position.symbol));
    accountRef.current = positionsAddressRef.current;
    setImportedBook(false);
    setReplay(null);
    setTab("rehearsal");
    const liveLoaded = await refresh(position.symbol);
    if (liveLoaded)
      tell(
        "Isolated position imported. Live mark, market rules and account taker fee loaded. Settled funding is already in the allocated margin.",
        false,
      );
  }

  async function reloadPosition() {
    if (!accountRef.current || !input.venuePosition) return;
    const request = ++requestRef.current;
    const operation = ++positionRequestRef.current;
    const lookup = accountRef.current;
    setPositionLoading(true);
    try {
      const positions = await fetchPositions(lookup);
      if (
        request !== requestRef.current ||
        lookup !== accountRef.current ||
        operation !== positionRequestRef.current
      )
        return;
      const latest = positions.find(
        (p) =>
          p.symbol === input.venuePosition.symbol &&
          p.side === input.venuePosition.side,
      );
      if (!latest)
        throw new Error(
          "The imported isolated position is no longer open. Import another position or start a manual scenario.",
        );
      await choosePosition(latest, true);
    } catch (e) {
      if (
        request === requestRef.current &&
        operation === positionRequestRef.current
      )
        tell(e.message, true);
    } finally {
      if (operation === positionRequestRef.current) setPositionLoading(false);
    }
  }
  const verdict =
    result?.status === "breached"
      ? "Model threshold breached"
      : result?.status === "unorderable"
        ? "Order size or price needs adjustment."
        : result?.exit.reason === "price-limit"
          ? "Your exit reaches its price limit."
          : result?.exit.reason === "depth-and-limit"
            ? "Depth and price limit constrain the exit."
            : result?.status === "partial"
              ? "Your exit runs out of depth."
              : "Exit fits the visible book.";
  async function copyDraft() {
    if (!result?.venue?.draft || needsRefresh || replay) return;
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(result.venue.draft, null, 2),
      );
      tell("Unsigned IOC planning fields copied. No order was submitted.");
    } catch {
      tell("Clipboard is unavailable in this browser.", true);
    }
  }
  const [detailTab, setDetailTab] = useState("trims");
  const tone =
    result?.status === "breached" || result?.status === "unorderable"
      ? "danger"
      : result && !result.exit.complete
        ? "amber"
        : "signal";
  const toneText = { danger: "text-danger", amber: "text-amber", signal: "text-signal" }[tone];
  const toneBar = { danger: "bg-danger", amber: "bg-amber", signal: "bg-signal" }[tone];
  const fillTone = !result ? "signal" : result.exit.complete ? "signal" : result.exit.coveragePct > 0 ? "amber" : "danger";
  const fillText = { danger: "text-danger", amber: "text-amber", signal: "text-signal" }[fillTone];
  const fillBar = { danger: "bg-danger", amber: "bg-amber", signal: "bg-signal" }[fillTone];
  const sourceText = replay
    ? "Historical replay"
    : importedBook
      ? "Imported snapshot"
      : book.source === "synthetic"
        ? "Synthetic fixture"
        : stale
          ? "Snapshot stale"
          : "Venue snapshot";
  const sourceTone =
    importedBook || book.source === "synthetic"
      ? "neutral"
      : stale
        ? "amber"
        : "signal";
  const constraint =
    result?.exit.reason === "order-constraints"
      ? "Published order constraints"
      : result?.exit.reason === "depth-and-limit"
        ? "Depth + price limit reached"
        : result?.exit.reason === "price-limit"
          ? "Price limit reached"
          : result?.exit.reason === "no-liquidity"
            ? "No remaining liquidity"
            : result?.exit.reason === "visible-depth"
              ? "Visible depth exhausted"
              : "Within visible depth";
  // Jump bar: switch to the right view/tab, then scroll the feature into view.
  const JUMPS = [
    { id: "verdict", label: "Verdict" },
    { id: "stress", label: "Stress" },
    { id: "depth", label: "Order book" },
    { id: "max-slice", label: "Largest slice", tab: "trims" },
    { id: "details", label: "Exit guard", tab: "live", spy: "live" },
    { id: "compare-title", label: "Compare venues", tab: "compare" },
    { id: "wallet-check", label: "Collateral check", tab: "trims" },
    { id: "venue-check", label: "Venue check", tab: "venue", venueOnly: true },
  ];
  const [activeJump, setActiveJump] = useState("verdict");
  const jumpLockRef = useRef(0);
  useEffect(() => {
    // Keep the active link visible in the horizontally scrolling strip (mobile).
    const strip = document.querySelector(".jump-bar ul");
    const link = strip?.querySelector('[aria-current="true"]');
    if (!strip || !link) return;
    const offset = link.offsetLeft - strip.clientWidth / 2 + link.clientWidth / 2;
    strip.scrollTo({ left: Math.max(0, offset), behavior: "smooth" });
  }, [activeJump]);
  const jumpTo = (item) => {
    setTab("rehearsal");
    if (item.tab) setDetailTab(item.tab);
    if (item.id === "venue-check") setVenueExpanded(true);
    setActiveJump(item.id);
    // Hold the clicked item active until the smooth scroll settles.
    jumpLockRef.current = Date.now() + 1200;
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.getElementById(item.id)?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          block: "start",
        }),
      ),
    );
  };
  // Scroll spy: the active item is the last visible jump target whose top has
  // passed under the sticky header; at the page bottom, the last target on screen.
  // "details" stands for Exit guard only while that tab is showing.
  useEffect(() => {
    if (tab !== "rehearsal") return;
    const HEADER = 140;
    const update = () => {
      if (Date.now() < jumpLockRef.current) return;
      const targets = JUMPS.map((j) => j.id)
        .filter((id) => (id !== "details" || detailTab === "live") && (id !== "compare-title" || detailTab === "compare"))
        .map((id) => ({ id, el: document.getElementById(id) }))
        .filter(({ el }) => el && el.offsetParent !== null)
        .map(({ id, el }) => ({ id, top: el.getBoundingClientRect().top }))
        .sort((a, b) => a.top - b.top);
      if (!targets.length) return;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const passed = targets.filter((t) => t.top <= HEADER);
      const onScreen = targets.filter((t) => t.top < window.innerHeight);
      const next = atBottom && onScreen.length
        ? onScreen[onScreen.length - 1].id
        : (passed[passed.length - 1] ?? targets[0]).id;
      setActiveJump(next);
    };
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [tab, detailTab, !!result?.venue]);
  const inspectVenue = () => {
    setDetailTab("venue");
    setVenueExpanded(true);
    requestAnimationFrame(() =>
      document.getElementById("details")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  return (
    <>
      <a href="#workspace" className="skip-link">
        Skip to rehearsal
      </a>
      <div className="app-backdrop pointer-events-none fixed inset-0 -z-10" aria-hidden="true">
        <LiquidMetalShader
          className="h-full w-full"
          baseColor="#171b21"
          metalColor="#7d8692"
          highlightColor="#c2f25f"
          distortion={0.7}
          scale={1.1}
          speed={0.35}
          pixelRatio={0.75}
          interactive={false}
        />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgb(8_9_11/0.06)_0%,rgb(8_9_11/0.22)_20%,rgb(8_9_11/0.62)_42%,rgb(8_9_11/0.86)_76%)]" />
      </div>
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/75 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center gap-4 px-4 sm:px-6 lg:px-8">
          <a
            className="brand flex items-center gap-2.5"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setTab("rehearsal");
            }}
            aria-label="Exitweft home"
          >
            <BrandMark />
            <span className="text-[17px] font-semibold tracking-tight">
              exitweft<span className="text-signal">.</span>
            </span>
          </a>
          <span className="hidden h-4 w-px bg-line-strong md:block" />
          <span className="hidden text-[13px] text-faint md:block">
            Exit rehearsal for Solana perps
          </span>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-[13px] text-faint sm:inline">Read-only · Solana</span>
            <Button size="sm" variant="ghost" onClick={() => setModal("method")}>
              <BookOpen />
              How it works
            </Button>
          </div>
        </div>
        {tab === "rehearsal" && (
          <nav className="jump-bar border-t border-line" aria-label="Jump to feature">
            <ul className="mx-auto flex h-11 max-w-[1360px] items-center gap-1 overflow-x-auto px-4 sm:px-6 lg:px-8 [scrollbar-width:none]">
              {JUMPS.filter((j) => !j.venueOnly || result?.venue).map((item) => (
                <li key={item.id} className="shrink-0">
                  <button
                    className={cn(
                      "inline-flex h-8 items-center rounded-lg px-3 text-[13px] font-medium transition-colors",
                      activeJump === item.id ? "bg-raised text-fg shadow-[0_0_0_1px_rgb(255_255_255/0.08)]" : "text-muted hover:text-fg",
                    )}
                    aria-current={activeJump === item.id ? "true" : undefined}
                    onClick={() => jumpTo(item)}
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-[1360px] px-4 pb-10 sm:px-6 lg:px-8">
        <section className={cn("relative flex items-end justify-between gap-6 pb-5 pt-6 md:pb-6 md:pt-10", IN_EXTENSION && "hidden")}>
          <div className="rise max-w-2xl">
            <h1 className="text-[2.1rem] font-semibold leading-[1.02] tracking-[-0.04em] sm:text-6xl">
              Rehearse the exit<span className="text-signal">.</span>
            </h1>
            <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-[#c3c8cf] [text-shadow:0_1px_14px_rgb(8_9_11/0.95)] sm:mt-4 sm:text-[17px]">
              Price is only half the risk. See how much of your position the
              book can actually absorb when the liquidity you need disappears.
            </p>
          </div>
          <HeroWeft />
        </section>
        <nav
          className={cn("workspace-nav mb-4 flex flex-wrap items-center justify-between gap-2", IN_EXTENSION && "pt-4")}
          aria-label="Workspace"
        >
            <div className="inline-flex rounded-xl border border-line bg-sunken p-1">
              {[
                ["rehearsal", "Rehearsal", <SlidersHorizontal key="i" />],
                ["saved", "Saved rehearsals", <Save key="i" />],
              ].map(([key, label, icon]) => (
                <button
                  key={key}
                  className={cn(
                    "tab inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-medium transition-colors [&_svg]:size-4",
                    tab === key
                      ? "active bg-raised text-fg shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
                      : "text-muted hover:text-fg",
                  )}
                  onClick={() => setTab(key)}
                >
                  {icon}
                  {key === "saved" ? (<><span className="max-[359px]:hidden">{label}</span><span className="min-[360px]:hidden">Saved</span></>) : label}
                  {key === "saved" && (
                    <span className="count rounded-md bg-white/5 px-1.5 font-mono text-[11px] text-faint">
                      {saved.length}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <Button size="md" variant="ghost" onClick={() => fileRef.current.click()}>
              <FileUp />
              Import rehearsal
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="visually-hidden"
              aria-label="Import rehearsal JSON"
              onChange={(e) => {
                importReceipt(e.target.files[0]);
                e.target.value = "";
              }}
            />
        </nav>

        {notice && (
          <div
            role={notice.error ? "alert" : "status"}
            className={cn(
              "notice rise mb-4 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm",
              notice.error
                ? "error border-danger/25 bg-danger-soft text-[#ffc4bc]"
                : "border-signal/20 bg-signal-soft text-[#dff5b5]",
            )}
          >
            {notice.error ? (
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : (
              <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            )}
            <span className="flex-1">{notice.message}</span>
            <button
              className="-m-1 rounded-md p-1 opacity-70 hover:bg-white/5 hover:opacity-100"
              aria-label="Dismiss message"
              onClick={() => setNotice(null)}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {tab === "saved" ? (
          <section id="workspace" className="saved-view">
            <Card className="p-5 sm:p-6">
              <SectionTitle title="Every scenario, replayable.">
                <span className="text-[13px] text-faint">
                  Stored only in this browser · up to 8
                </span>
              </SectionTitle>
              {!saved.length ? (
                <div className="empty-state mt-6 grid place-items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-16 text-center">
                  <span className="grid size-12 place-items-center rounded-xl border border-line bg-raised">
                    <BrandMark size={24} />
                  </span>
                  <h3 className="text-base font-semibold">A quiet notebook. For now.</h3>
                  <p className="max-w-sm text-sm text-muted">
                    Save a rehearsal to revisit its position, book, and assumptions.
                  </p>
                  <Button variant="primary" className="mt-2" onClick={() => setTab("rehearsal")}>
                    Create a rehearsal
                  </Button>
                </div>
              ) : (
                <div className="saved-list mt-5 divide-y divide-line overflow-hidden rounded-xl border border-line">
                  {saved.map((r, i) => (
                    <article
                      className="saved-row flex flex-wrap items-center gap-3 bg-sunken/60 px-4 py-3.5 transition-colors hover:bg-raised/60"
                      key={i}
                    >
                      <div className="min-w-0 flex-1">
                        <strong className="text-sm font-semibold">
                          {isVenueSymbol(r?.payload?.input?.symbol)
                            ? r.payload.input.symbol
                            : "Unknown"}{" "}
                          · {r?.payload?.input?.side === "short" ? "Short" : "Long"}
                        </strong>
                        <p className="mt-0.5 text-[13px] text-faint">
                          {Number.isFinite(r?.payload?.createdAt)
                            ? new Date(r.payload.createdAt).toLocaleString()
                            : "Unrecognized receipt"}{" "}
                          ·{" "}
                          {LIVE_SOURCES.includes(r?.payload?.book?.source)
                            ? "Venue snapshot"
                            : "Synthetic fixture"}
                        </p>
                      </div>
                      <code className="rounded-md bg-white/5 px-2 py-1 font-mono text-[11px] text-muted">
                        {typeof r?.sha256 === "string" ? r.sha256.slice(0, 12) : "Invalid hash"}
                      </code>
                      <Button size="sm" onClick={() => loadReceipt(r)}>
                        Verify & replay
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete rehearsal ${i + 1}`}
                        onClick={() => {
                          try {
                            const next = saved.filter((_, index) => index !== i);
                            localStorage.setItem(storageKey, JSON.stringify(next));
                            setSaved(next);
                          } catch {
                            tell("Browser storage is unavailable.", true);
                          }
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </article>
                  ))}
                </div>
              )}
            </Card>
          </section>
        ) : (
          <section
            id="workspace"
            className="workspace flex flex-col gap-4 lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-5"
          >
            {/* Left rail: inputs */}
            <div className="contents lg:flex lg:flex-col lg:gap-4">
              <Card
                className={cn(
                  "position-panel order-1 p-4 sm:p-5",
                  positionExpanded ? "expanded" : "collapsed",
                )}
              >
                <div className="panel-heading flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold">Your position</h2>
                    </div>
                    <p
                      className="mobile-position-summary mt-1 truncate font-mono text-[13px] text-muted lg:hidden"
                      title={`${num(Number(input.quantity) || 0)} ${input.symbol} ${input.side}`}
                    >
                      {num(Number(input.quantity) || 0)} {input.symbol} {input.side}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mobile-position-toggle shrink-0 lg:hidden max-[359px]:px-2"
                    aria-expanded={positionExpanded}
                    aria-label={positionExpanded ? "Done" : "Edit position"}
                    onClick={() => setPositionExpanded(!positionExpanded)}
                  >
                    <span className="max-[359px]:sr-only">{positionExpanded ? "Done" : "Edit position"}</span>
                    <SlidersHorizontal />
                  </Button>
                </div>
                <div className={cn("mt-5 grid gap-4", !positionExpanded && "max-lg:hidden")}>
                  <div className="grid gap-1.5">
                    <Label>Venue</Label>
                    <div
                      className="venue-switch grid grid-cols-2 gap-1 rounded-lg border border-line bg-sunken p-1"
                      role="group"
                      aria-label="Venue"
                    >
                      {[
                        ["pacifica", "Pacifica"],
                        ["phoenix", "Phoenix"],
                      ].map(([key, label]) => (
                        <button
                          key={key}
                          aria-pressed={exchange === key}
                          className={cn(
                            "h-8 rounded-md text-[13px] font-medium transition-colors",
                            exchange === key
                              ? "bg-raised text-fg shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
                              : "text-muted hover:text-fg",
                          )}
                          onClick={() => switchExchange(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] leading-snug text-faint">
                      {exchange === "phoenix"
                        ? "Phoenix runs its order book onchain on Solana. Live data only."
                        : "Pacifica: live data, plus offline SOL/BTC/ETH fixtures."}
                    </p>
                  </div>
                  <Button
                    className="import-position w-full"
                    onClick={() => {
                      setModal("position");
                      setPositions(null);
                    }}
                  >
                    <Wallet />
                    {exchange === "phoenix" ? "Import public position (Pacifica)" : "Import public position"}
                  </Button>
                  <div className="flex items-center gap-3 text-xs text-faint">
                    <span className="h-px flex-1 bg-line" />
                    or enter a scenario
                    <span className="h-px flex-1 bg-line" />
                  </div>
                  <label className="field market-select grid gap-1.5">
                    <Label>Market</Label>
                    <select
                      aria-label="Market"
                      className="control"
                      value={input.symbol}
                      onChange={(e) => setMarket(e.target.value)}
                    >
                      {exchange === "phoenix" ? (
                        <optgroup label={`Phoenix perps · onchain order book (${phoenixMarkets.length || 1})`}>
                          {(phoenixMarkets.length ? phoenixMarkets : [input.symbol]).map((s) => (
                            <option key={s} value={s}>
                              {s}–PERP
                            </option>
                          ))}
                        </optgroup>
                      ) : (
                        <>
                          <optgroup label="With offline fixture">
                            {MARKETS.map((s) => (
                              <option key={s} value={s}>
                                {s}–PERP
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label={`More Pacifica perps · live data (${markets.filter((m) => !MARKETS.includes(m)).length})`}>
                            {markets
                              .filter((s) => !MARKETS.includes(s))
                              .map((s) => (
                                <option key={s} value={s}>
                                  {s}–PERP
                                </option>
                              ))}
                          </optgroup>
                        </>
                      )}
                    </select>
                  </label>
                  <div
                    className="segmented grid grid-cols-2 gap-1 rounded-lg border border-line bg-sunken p-1"
                    role="group"
                    aria-label="Position side"
                  >
                    {["long", "short"].map((side) => (
                      <button
                        key={side}
                        aria-pressed={input.side === side}
                        className={cn(
                          "h-8 rounded-md text-[13px] font-medium capitalize transition-colors",
                          input.side === side
                            ? side === "long"
                              ? "selected bg-signal/15 text-signal shadow-[inset_0_0_0_1px_rgb(194_242_95/0.3)]"
                              : "selected short bg-danger/15 text-danger shadow-[inset_0_0_0_1px_rgb(255_122_107/0.3)]"
                            : "text-muted hover:text-fg",
                        )}
                        onClick={() => changed("side", side)}
                      >
                        {side === "long" ? "Long" : "Short"}
                      </button>
                    ))}
                  </div>
                  <Field
                    id="quantity"
                    label="Position size"
                    value={input.quantity}
                    min={0.000001}
                    onChange={(v) => numeric("quantity", v)}
                    suffix={input.symbol}
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <Field
                      id="entry"
                      label="Entry price"
                      value={input.entry}
                      min={0.000001}
                      onChange={(v) => numeric("entry", v)}
                      suffix="USD"
                    />
                    <Field
                      id="collateral"
                      label="Collateral"
                      value={input.collateral}
                      onChange={(v) => numeric("collateral", v)}
                      suffix="USD"
                    />
                  </div>
                  <dl className="position-summary grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line">
                    <div className="bg-sunken px-3 py-2.5">
                      <dt className="text-xs text-faint">Entry notional</dt>
                      <dd className="mt-0.5 font-mono text-sm tabular">
                        {typeof input.quantity === "number" && typeof input.entry === "number"
                          ? money(input.quantity * input.entry)
                          : "—"}
                      </dd>
                    </div>
                    <div className="bg-sunken px-3 py-2.5">
                      <dt className="text-xs text-faint">Entry leverage</dt>
                      <dd className="mt-0.5 font-mono text-sm tabular">
                        {input.collateral > 0
                          ? `${num((input.quantity * input.entry) / input.collateral, 1)}×`
                          : "—"}
                      </dd>
                    </div>
                  </dl>
                  <p className="side-note flex gap-2 text-xs leading-relaxed text-faint">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    One isolated position. Cross-margin and liquidation execution are
                    excluded. Live data adds venue mark, rules, account fees and
                    funding scenarios.
                  </p>
                  <Button
                    variant="link"
                    size="sm"
                    className="assumptions-link justify-start"
                    onClick={() => setModal("assumptions")}
                  >
                    Review model assumptions
                    <SlidersHorizontal />
                  </Button>
                </div>
              </Card>

              {(
                <Card id="stress" className="jump-target scenario-panel order-3 p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold">Stress scenario</h2>
                      <p className="mt-0.5 text-xs text-faint">
                        {pulling ? "Liquidity pull · hypothetical" : "Recalculates instantly"}
                      </p>
                      <button
                        className="glossary-link mt-1 block text-xs text-signal underline decoration-signal/40 underline-offset-4 hover:decoration-signal"
                        onClick={() => setModal("glossary")}
                      >
                        Terms explained
                      </button>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="pull-demo"
                      onClick={playLiquidityPull}
                      disabled={pulling || !result}
                      aria-label="Play a hypothetical liquidity pull from a full book to 65 percent removed"
                    >
                      {pulling ? <LoaderCircle className="animate-spin" /> : <Play />}
                      {pulling ? "Pulling…" : "Depth pull"}
                    </Button>
                  </div>
                  <div className="scenario-controls mt-5 grid gap-5">
                    <RangeField
                      id="shock"
                      label="Adverse price move"
                      display={`${input.side === "long" ? "−" : "+"}${input.shockPct}%`}
                      value={input.shockPct}
                      min={0}
                      max={30}
                      step={0.5}
                      onChange={(v) => numeric("shockPct", v)}
                      extents={["0%", "30%"]}
                    />
                    <RangeField
                      id="liquidity"
                      label="Liquidity removed"
                      display={`${input.removedPct}%`}
                      value={input.removedPct}
                      min={0}
                      max={100}
                      step={5}
                      disabled={pulling}
                      onChange={(v) => numeric("removedPct", v)}
                      extents={["Full book", "No liquidity"]}
                    />
                    <RangeField
                      id="reduction"
                      label="Reduce position by"
                      display={`${input.closePct}%`}
                      value={input.closePct}
                      min={1}
                      max={100}
                      step={1}
                      onChange={(v) => numeric("closePct", v)}
                      extents={["1%", "Full close"]}
                    />
                  </div>
                  <p className="depth-budget mt-5 rounded-lg border border-line bg-sunken px-3 py-2.5 text-xs leading-relaxed text-muted">
                    <strong className="font-medium text-fg">Depth budget · </strong>
                    {!result ? (
                      "Available once the inputs are valid."
                    ) : result.liquidityCliffPct === null ? (
                      "Even the original visible book cannot cover the requested exit within this price limit."
                    ) : (
                      <>
                        removing more than{" "}
                        <strong className="font-mono font-medium text-amber">
                          {pct(result.liquidityCliffPct)}
                        </strong>{" "}
                        of visible depth makes this exit partial.
                      </>
                    )}
                  </p>
                </Card>
              )}
            </div>

            {/* Main column: results */}
            <div className="analysis-panel contents min-w-0 lg:flex lg:flex-col lg:gap-4">
              <Card id="verdict" className="jump-target order-2 overflow-hidden">
                <div className="market-bar flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-line px-5 py-4">
                  <div className="market-identity flex items-center gap-3">
                    <span className="market-token grid size-9 place-items-center rounded-full border border-line-strong bg-raised text-base text-signal">
                      {input.symbol === "SOL" ? "◎" : input.symbol === "BTC" ? "₿" : input.symbol === "ETH" ? "Ξ" : input.symbol.replace(/^k/, "").slice(0, 1).toUpperCase()}
                    </span>
                    <div className="leading-tight">
                      <strong className="block text-sm font-semibold">{input.symbol}–PERP</strong>
                      <span className="text-xs text-faint">{venueName} · Solana{book.source === "phoenix" ? " · onchain book" : ""}</span>
                    </div>
                  </div>
                  <div className="market-price leading-tight">
                    <strong className="block font-mono text-sm font-medium tabular">
                      {result ? money(result.mid, 2) : "—"}
                    </strong>
                    <span className="text-xs text-faint">Book midpoint</span>
                  </div>
                  <div className="ml-auto flex items-center gap-2">
                    <Badge
                      tone={sourceTone}
                      className={cn(
                        "source-label",
                        importedBook || book.source === "synthetic" ? "fixture" : stale ? "stale" : "live",
                      )}
                    >
                      <span className={cn("live-dot size-1.5", sourceTone === "signal" && !replay && "pulse")} />
                      <span className="max-[359px]:hidden">{sourceText}</span>
                      <span className="min-[360px]:hidden">{sourceText.split(" ").at(-1).replace(/^./, (c) => c.toUpperCase())}</span>
                    </Badge>
                    <Button
                      size="sm"
                      className={cn("refresh", loading && "loading")}
                      disabled={loading}
                      onClick={() => refresh()}
                    >
                      <RefreshCw className={loading ? "animate-spin" : ""} />
                      {loading ? "Fetching…" : "Refresh live"}
                    </Button>
                  </div>
                </div>
                <div className="source-detail flex flex-wrap items-center justify-between gap-2 px-5 pt-3 text-xs text-faint">
                  <span>
                    {book.source === "synthetic"
                      ? "Illustrative prices and depth. Not a live quote."
                      : `${importedBook ? "Receipt timestamp" : "Venue time"} ${new Date(book.timestamp).toLocaleTimeString()} · ${Math.max(0, Math.floor((now - book.timestamp) / 1000))}s old · visible levels only`}
                  </span>
                  <Button variant="link" size="sm" className="h-auto text-xs" onClick={fixture}>
                    {book.source === "synthetic" ? "Reset fixture" : "Use fixture"}
                  </Button>
                </div>
                {book.source === "phoenix" && (
                  <div className="onchain-book mx-5 mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-signal/20 bg-signal-soft px-3 py-2 text-xs">
                    <strong className="font-medium text-signal">Onchain order book</strong>
                    <span className="font-mono text-muted">
                      Solana slot {book.slot ? book.slot.toLocaleString("en-US") : "—"}
                    </span>
                    <span className="text-muted">
                      {onchainBook?.status === "verified"
                        ? `· market account decoded on Solana at slot ${onchainBook.slot?.toLocaleString("en-US")}: Phoenix program owner, ${onchainBook.header.symbol} market, lot size and ${(onchainBook.header.takerFeePpm / 100).toFixed(2)} bps taker fee match this rehearsal`
                        : onchainBook?.status === "checking"
                          ? "· reading the market account on Solana…"
                          : onchainBook?.status === "mismatch"
                            ? onchainBook.reason === "owner"
                              ? "· warning: this account is not owned by the Phoenix program"
                              : onchainBook.reason === "layout"
                                ? "· the market account layout was not recognised"
                                : `· warning: onchain ${Object.keys(onchainBook.checks).filter((k) => !onchainBook.checks[k]).join(", ")} differs from Phoenix's API`
                            : onchainBook?.status === "unavailable"
                              ? "· Solana RPC unavailable for verification"
                              : ""}
                    </span>
                  </div>
                )}
                <VenueSummary result={result} onInspect={inspectVenue} venueName={venueName} />
                {analysis.error ? (
                  <div
                    className="invalid-state grid place-items-center gap-2 px-6 py-16 text-center"
                    role={analysis.pending || analysis.unavailable ? "status" : "alert"}
                  >
                    <span className="mb-2 grid size-12 place-items-center rounded-xl bg-raised text-amber">
                      {analysis.pending ? (
                        <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="size-5" aria-hidden="true" />
                      )}
                    </span>
                    <h3 className="text-base font-semibold">
                      {analysis.pending
                        ? "Loading venue data"
                        : analysis.unavailable
                          ? "Venue data unavailable"
                          : "Review your position inputs"}
                    </h3>
                    <p className="max-w-md text-sm text-muted">{analysis.error}</p>
                    <p className="max-w-md text-xs text-faint">
                      {analysis.pending
                        ? "The position will be evaluated when every required response passes validation."
                        : "The model will update when the inputs and required data are valid."}
                    </p>
                  </div>
                ) : (
                  <div
                    className={cn("verdict-panel grid md:grid-cols-[minmax(250px,300px)_minmax(0,1fr)]", result.status)}
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    <div className="verdict-gauge relative overflow-hidden border-b border-line p-5 sm:p-6 md:border-b-0 md:border-r" data-tone={fillTone}>
                      <div className="coverage-label text-[13px] text-muted">Stressed exit coverage</div>
                      <CoverageNumber
                        value={result.exit.coveragePct}
                        className={cn("coverage-number mt-1 font-mono text-7xl font-medium leading-none tracking-[-0.06em] tabular sm:text-[5.5rem]", fillText)}
                      />
                      <div className="coverage-track mt-5" aria-hidden="true">
                        <span className="block">
                          <WeftGauge value={result.exit.coveragePct} tone={fillTone} />
                        </span>
                      </div>
                      <div className="fill-constraint mt-3 flex items-center justify-between gap-3 text-xs">
                        <span className="font-mono text-faint">{input.slippageBps} bps limit</span>
                        <strong className={cn("font-medium", fillTone === "signal" ? "text-muted" : fillText)}>
                          {constraint}
                        </strong>
                      </div>
                    </div>
                    <div className="min-w-0 p-5 sm:p-6">
                      <h3 className={cn("text-xl font-semibold sm:text-2xl", tone === "danger" && "text-danger")}>{verdict}</h3>
                      <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
                        {result.breachedBefore
                          ? "Equity is already at or below the model maintenance threshold before the exit. Execution cannot be assumed."
                          : result.status === "breached"
                            ? result.remaining === 0
                              ? "Modeled execution costs leave a capital deficit after closing. Do not treat this as a funded execution plan."
                              : "After modeled execution costs and the collateral scenario, remaining equity is below maintenance. Do not treat this as an orderly executable exit."
                            : result.status === "unorderable"
                              ? result.venue?.orderIssues?.includes("above-maximum") &&
                                result.venue.maxOrderUsd > 0 &&
                                result.venue.mark > 0
                                ? (() => {
                                    const notional = result.exit.requested * result.venue.mark;
                                    const orders = Math.ceil(notional / result.venue.maxOrderUsd);
                                    const slicePct = Math.max(
                                      1,
                                      Math.floor((result.venue.maxOrderUsd / result.venue.mark / Number(input.quantity)) * 100),
                                    );
                                    return `This ${money(notional)} close is above ${venueName}'s ${money(result.venue.maxOrderUsd)} per-order maximum, so no single order can fill it. It needs at least ${orders} orders. Set Reduce position by to ${slicePct}% or less to rehearse one slice against the book.`;
                                  })()
                                : "The reduction fails the published size or price checks. Inspect the order constraints below; no fill is assumed."
                              : !result.exit.complete
                                ? `${num(result.exit.unfilled)} ${input.symbol} of your requested exit has no fill within the visible book and price limit.`
                                : `${num(result.exit.filled)} ${input.symbol} fits within the visible levels and your price limit. Actual execution can differ.`}
                      </p>
                      <dl className="verdict-stats mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-5 2xl:grid-cols-4">
                        {[
                          [result.venue ? "Lot-sized exit" : "Requested exit", `${num(result.exit.requested)} ${input.symbol}`],
                          ["Modeled fill", `${num(result.exit.filled)} ${input.symbol}`],
                          ["Left unfilled", `${num(result.exit.unfilled, 3)} ${input.symbol}`],
                          ["Average fill", result.exit.average === null ? "No fill" : money(result.exit.average, 2)],
                        ].map(([k, v]) => (
                          <div key={k} className="min-w-0">
                            <dt className="text-xs text-faint">{k}</dt>
                            <dd className="mt-1 break-words font-mono text-sm tabular">{v}</dd>
                          </div>
                        ))}
                      </dl>
                      {(() => {
                        const bp = analysis.breakPoint;
                        const ref = result.venue?.mark ?? result.mid;
                        const sign = input.side === "long" ? -1 : 1;
                        const tone = !bp
                          ? "signal"
                          : bp.pct <= input.shockPct
                            ? "danger"
                            : bp.pct < input.shockPct * 2
                              ? "amber"
                              : "signal";
                        const price = bp ? ref * (1 + (sign * bp.pct) / 100) : null;
                        return (
                          <div
                            className={cn(
                              "break-point mt-5 grid gap-1 rounded-xl border px-4 py-3 text-sm",
                              tone === "danger"
                                ? "border-danger/25 bg-danger-soft"
                                : tone === "amber"
                                  ? "border-amber/25 bg-amber-soft"
                                  : "border-line bg-sunken",
                            )}
                          >
                            <span className="text-xs text-muted">Breaking point</span>
                            <span className="min-w-0">
                              {!bp ? (
                                <>Margin holds through a <strong className="font-mono font-medium">{input.side === "long" ? "−" : "+"}50%</strong> move in this scenario.</>
                              ) : bp.pct === 0 ? (
                                <strong className="font-medium text-danger">Already past the model margin threshold at today&rsquo;s price.</strong>
                              ) : (
                                <>
                                  A{" "}
                                  <strong className={cn("font-mono font-medium", tone === "danger" ? "text-danger" : tone === "amber" ? "text-amber" : "text-fg")}>
                                    {input.side === "long" ? "−" : "+"}
                                    {bp.pct}%
                                  </strong>{" "}
                                  move (≈ {money(price, 2)}) breaks the model margin.
                                </>
                              )}
                            </span>
                            {bp && bp.pct > 0 && (
                              <span className="text-xs text-faint">
                                Your stress scenario tests a {input.side === "long" ? "−" : "+"}
                                {input.shockPct}% move.
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                )}
              </Card>

              <div className="order-4 flex min-w-0 flex-col gap-4">
                {result && (
                  <>
                    <Card id="depth" className="jump-target depth-panel p-5 sm:p-6">
                      <SectionTitle title="Can the book take your exit?">
                        <div className="flex items-center gap-4">
                          <div className="chart-legend hidden items-center gap-4 text-xs text-muted sm:flex">
                            <span className="flex items-center gap-2">
                              <i className="inline-block h-0 w-4 border-t border-dashed border-[#4a5059]" />
                              Original depth
                            </span>
                            <span className="flex items-center gap-2">
                              <i className="inline-block h-0.5 w-4 rounded bg-signal" />
                              After shock
                            </span>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setModal("method")}
                            aria-label="Explain depth chart"
                          >
                            <CircleHelp />
                          </Button>
                        </div>
                      </SectionTitle>
                      <div className="mt-4">
                        <DepthChart result={result} input={input} book={book} />
                      </div>
                      <div className="chart-caption mt-2 flex flex-wrap justify-between gap-2 text-xs text-faint">
                        <span className="flex items-center gap-1.5">
                          <Layers className="size-3.5" aria-hidden="true" />
                          Top {book.bids.length} bid / {book.asks.length} ask levels only · deeper liquidity not visible
                        </span>
                        <span>No replenishment assumed</span>
                      </div>
                    </Card>

                    <Card className="metrics-strip grid grid-cols-2 gap-px overflow-hidden bg-line p-0 xl:grid-cols-4">
                      <Stat
                        className="bg-panel p-5"
                        label={result.venue ? "Stressed mark" : "Stressed midpoint"}
                        value={money(result.stressMark, 2)}
                        hint={`After ${input.shockPct}% adverse move`}
                      />
                      <Stat
                        className="bg-panel p-5"
                        label="Exit friction"
                        value={money(result.exit.slippageCost + result.fees, 2)}
                        hint={`Slippage + ${result.venue?.feeBps ?? input.feeBps} bps fee`}
                      />
                      <Stat
                        className="bg-panel p-5"
                        label="Remaining position"
                        value={
                          <>
                            {num(result.remaining)} <span className="text-sm text-faint">{input.symbol}</span>
                          </>
                        }
                        hint={`${money(result.remainingNotional)} exposure`}
                      />
                      <Stat
                        className="bg-panel p-5"
                        label="Margin headroom"
                        tone={result.remaining === 0 ? undefined : result.buffer > 0 ? "positive" : "negative"}
                        value={result.remaining === 0 ? "Closed" : money(result.buffer)}
                        hint={
                          <>
                            Equity less {result.venue && !result.venue.customRates ? "venue" : "assumed"} maintenance
                            {result.venue && (
                              <span className="metric-policy mt-0.5 block text-amber/90">
                                {input.collateralPolicy === "proportional"
                                  ? "Proportional release scenario"
                                  : "Retained equity scenario"}
                              </span>
                            )}
                          </>
                        }
                      />
                    </Card>

                    <Card id="details" className="jump-target p-5 sm:p-6">
                      <Tabs value={detailTab} onValueChange={setDetailTab}>
                        <TabsList aria-label="Rehearsal details">
                          <TabsTrigger value="trims" aria-label="Trim options"><span className="sm:hidden">Trims</span><span className="hidden sm:inline">Trim options</span></TabsTrigger>
                          <TabsTrigger value="live" aria-label="Exit guard"><span className="sm:hidden">Guard</span><span className="hidden sm:inline">Exit guard</span></TabsTrigger>
                          <TabsTrigger value="compare" aria-label="Compare venues"><span className="sm:hidden">Compare</span><span className="hidden sm:inline">Compare venues</span></TabsTrigger>
                          {result.venue && <TabsTrigger value="venue" aria-label="Venue check"><span className="sm:hidden">Venue</span><span className="hidden sm:inline">Venue check</span></TabsTrigger>}
                        </TabsList>

                        <TabsContent value="trims" className="mt-5">
                          <section className="comparison-panel @container">
                            <SectionTitle title="Less exposure. How much less?">
                              <span className="table-note text-xs text-faint">
                                Same shock · {input.targetPct}% equity ratio target
                                {result.venue
                                  ? ` · ${input.collateralPolicy === "proportional" ? "proportional release" : "retained equity"}`
                                  : ""}
                              </span>
                            </SectionTitle>
                            <div id="max-slice" className="jump-target max-slice mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-signal/20 bg-signal-soft px-4 py-3">
                              <div className="min-w-0 text-sm">
                                <div className="text-xs text-muted">Largest single order that fully fills</div>
                                {analysis.maxSlice ? (
                                  <div className="mt-0.5">
                                    <strong className="font-mono font-medium text-signal tabular">
                                      {analysis.maxSlice.pct}% · {num(analysis.maxSlice.quantity)} {input.symbol}
                                    </strong>
                                    <span className="text-muted">
                                      {analysis.maxSlice.pct >= 100
                                        ? " — the full position fits in one order"
                                        : ` — a full close needs about ${analysis.maxSlice.slices} such orders, each against a refilled book`}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="mt-0.5 text-amber">
                                    None — even a 1% reduction runs out of depth or breaks the order rules at this limit.
                                  </div>
                                )}
                              </div>
                              {analysis.maxSlice &&
                                (analysis.maxSlice.pct !== input.closePct ? (
                                  <Button size="sm" onClick={() => changed("closePct", analysis.maxSlice.pct)}>
                                    Rehearse this slice
                                  </Button>
                                ) : (
                                  <Badge tone="signal" className="slice-active" aria-live="polite">
                                    <Check className="size-3.5" aria-hidden="true" />
                                    Rehearsing this slice
                                  </Badge>
                                ))}
                            </div>
                            <div
                              className="table-scroll mt-4"
                              tabIndex="0"
                              role="region"
                              aria-label="Reduction comparison"
                            >
                              <table role="table" className="cmp-table w-full text-sm">
                                <thead role="rowgroup">
                                  <tr role="row" className="text-left text-xs text-faint">
                                    <th scope="col" role="columnheader" className="pb-2 font-medium">Reduction</th>
                                    <th scope="col" role="columnheader" className="pb-2 text-right font-medium">Exit filled</th>
                                    <th scope="col" role="columnheader" className="pb-2 text-right font-medium">Remaining</th>
                                    <th scope="col" role="columnheader" className="pb-2 text-right font-medium">Equity ratio</th>
                                    <th scope="col" role="columnheader" className="pb-2 text-right font-medium">Extra collateral</th>
                                  </tr>
                                </thead>
                                <tbody role="rowgroup">
                                  {analysis.comparisons.map(({ closePct, result: r }) => {
                                    const selected = input.closePct === closePct;
                                    return (
                                      <tr
                                        role="row"
                                        key={closePct}
                                        className={cn(selected && "selected-row")}
                                      >
                                        <td role="cell">
                                          <button
                                            className="reduction-button inline-flex items-center gap-2 font-medium text-fg hover:text-signal"
                                            onClick={() => changed("closePct", closePct)}
                                            aria-label={`Compare ${closePct}% reduction`}
                                            aria-pressed={selected}
                                          >
                                            {closePct === 100 ? "Full close" : `Trim ${closePct}%`}
                                            {selected && (
                                              <span className="row-marker rounded-md bg-signal/15 px-1.5 py-0.5 text-[11px] text-signal">
                                                Selected
                                              </span>
                                            )}
                                          </button>
                                        </td>
                                        <td role="cell">
                                          <span className="mobile-cell-label" aria-hidden="true">Exit filled</span>
                                          <span className={cn("font-mono tabular", !r.exit.complete ? "warning-text text-amber" : "positive text-signal")}>
                                            {pct(r.exit.coveragePct)}
                                          </span>
                                        </td>
                                        <td role="cell">
                                          <span className="mobile-cell-label" aria-hidden="true">Remaining size</span>
                                          <span className="font-mono tabular">{num(r.remaining)} {input.symbol}</span>
                                        </td>
                                        <td role="cell">
                                          <span className="mobile-cell-label" aria-hidden="true">Equity ratio</span>
                                          <span className="font-mono tabular">
                                            {r.equityRatio === null ? "Closed" : pct(r.equityRatio)}
                                          </span>
                                        </td>
                                        <td role="cell">
                                          <span className="mobile-cell-label" aria-hidden="true">Extra collateral</span>
                                          <span className="cell-stack grid">
                                            <span className="font-mono tabular">{money(r.topUp)}</span>
                                            <span
                                              className={cn(
                                                "subtle-tag text-[11px]",
                                                r.status === "breached" ? "text-danger/90" : !r.exit.complete ? "text-amber/90" : "text-faint",
                                              )}
                                            >
                                              {r.status === "unorderable"
                                                ? "Over order size limit"
                                                : r.status === "breached"
                                                ? "Threshold breached"
                                                : !r.exit.complete
                                                  ? "Partial exit"
                                                  : r.topUp === 0
                                                    ? "Target met in model"
                                                    : "Below target"}
                                            </span>
                                          </span>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                            <p className="comparison-note mt-4 text-xs leading-relaxed text-faint">
                              Collateral targets use the actual modeled fill, including partial
                              fills. Adding collateral does not create exit liquidity.
                            </p>
                            <WalletCheck
                              address={accountRef.current || ""}
                              topUp={result.topUp}
                              trimLabel={input.closePct === 100 ? "a full close" : `a ${input.closePct}% trim`}
                            />
                          </section>
                        </TabsContent>

                        <TabsContent value="compare" className="mt-5">
                          <CompareVenues input={input} onUseVenue={(id) => switchExchange(id)} />
                        </TabsContent>

                        <TabsContent value="live" className="mt-5">
                          <CapacityMonitor
                            book={book}
                            input={input}
                            breakPrice={
                              analysis.breakPoint && analysis.breakPoint.pct > 0
                                ? (result.venue?.mark ?? result.mid) * (1 + ((input.side === "long" ? -1 : 1) * analysis.breakPoint.pct) / 100)
                                : null
                            }
                          />
                        </TabsContent>

                        {result.venue && (
                          <TabsContent value="venue" className="mt-5">
                            <VenuePanel
                              venueName={venueName}
                              expanded={venueExpanded}
                              setExpanded={setVenueExpanded}
                              result={result}
                              input={input}
                              onChange={changed}
                              copyDraft={copyDraft}
                              draftDisabled={needsRefresh || !!replay}
                              reloadPosition={reloadPosition}
                              canReloadPosition={!!accountRef.current && !replay}
                              reloadingPosition={positionLoading || loading}
                              editAssumptions={() => setModal("assumptions")}
                            />
                          </TabsContent>
                        )}
                      </Tabs>
                    </Card>
                  </>
                )}

                <Card className="report-bar flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 lg:flex-col lg:items-stretch xl:flex-row xl:items-center">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-raised text-muted">
                      {replay ? <Check className="size-4 text-signal" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 text-sm">
                      {replay ? (
                        <>
                          Verified replay · {replayVersion}{" "}
                          <code className="font-mono text-xs text-muted">{replay.slice(0, 12)}</code>
                        </>
                      ) : (
                        <>
                          <span className="block font-medium">Keep the inputs. Replay the outcome.</span>
                          <small className="text-xs text-faint">Private to this device until you export.</small>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="report-actions flex flex-wrap gap-2">
                    <Button variant="ghost" disabled={!result} onClick={copyShareLink}>
                      <Link2 />
                      Share link
                    </Button>
                    <Button
                      disabled={!result || needsRefresh || !!replay || saving}
                      onClick={() => save(true)}
                    >
                      <ArrowDownToLine />
                      Export JSON
                    </Button>
                    <Button
                      variant="primary"
                      disabled={!result || needsRefresh || !!replay || saving}
                      onClick={() => save()}
                    >
                      <Save />
                      {saving ? "Saving…" : "Save rehearsal"}
                    </Button>
                  </div>
                </Card>
                {(needsRefresh || replay) && (
                  <p className="save-hint -mt-2 px-1 text-xs text-amber/90">
                    {replay
                      ? "Historical replay is read-only. Change an assumption to start a new scenario; venue data must be refreshed."
                      : importedBook && LIVE_SOURCES.includes(book.source)
                        ? "Imported venue data is not authenticated. Refresh live data before saving a new rehearsal."
                        : "Snapshot is older than 30 seconds. Refresh live data to save or export a new rehearsal."}
                  </p>
                )}
              </div>
            </div>
          </section>
        )}

        <footer className="mt-10 flex flex-col gap-3 border-t border-line pt-6 text-xs text-faint sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <BrandMark size={16} />
            <span>Rehearse the exit. Keep your judgment.</span>
          </div>
          <span className="font-mono">Read-only · No wallet signatures · {ENGINE_VERSION}</span>
          <span className="flex items-center gap-4">
            {!IN_EXTENSION && (
              <a className="text-xs text-muted underline-offset-4 hover:text-fg hover:underline" href="/exitweft-extension.zip" download>
                Chrome extension
              </a>
            )}
            <Button variant="link" size="sm" className="h-auto text-xs" onClick={() => setModal("glossary")}>
              Glossary
            </Button>
            <Button variant="link" size="sm" className="h-auto text-xs" onClick={() => setModal("method")}>
              Model & limitations
              <Info />
            </Button>
          </span>
        </footer>
      </main>

      {modal === "method" && (
        <Modal title="A rehearsal, with the seams visible." onClose={() => setModal(null)}>
          <p className="text-[15px] text-fg">
            A quoted price says little about how much you can exit. Exitweft puts
            the visible book next to your position.
          </p>
          <ol className="grid gap-3">
            {[
              ["Set one isolated position.", "Use a synthetic scenario, enter your own inputs, or read a supported public Pacifica position."],
              ["Shock price and depth together.", "Move the book against your position and remove a percentage of every level. A long sells into bids; a short buys asks."],
              ["Walk the remaining levels.", "Fill best price first, within your slippage limit. Report every unfilled unit. Assume no new orders or hidden depth."],
              ["Recompute residual risk.", "Deduct slippage and taker fees from stressed equity. Compare residual exposure against your maintenance and equity-ratio assumptions."],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3 rounded-xl border border-line bg-sunken p-3.5">
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-signal/15 font-mono text-xs text-signal">
                  {i + 1}
                </span>
                <span>
                  <strong className="block font-medium text-fg">{t}</strong>
                  <span className="mt-0.5 block">{d}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="method-warning flex gap-3 rounded-xl border border-amber/20 bg-amber-soft p-3.5 text-[#f3d6ab]">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              Live risk uses Pacifica’s mark price, documented market maintenance
              ratio and the account taker fee when imported. Execution depth uses
              the book midpoint. Funding projections hold the next-hour rate
              constant. Cross-margin, liquidation execution, latency and market
              reaction remain excluded. Post-close collateral allocation is an
              explicit scenario, not a verified venue rule.
            </p>
          </div>
          <h3 className="pt-2 text-base font-semibold text-fg">Receipts prove integrity, not truth.</h3>
          <p>
            Exports include complete inputs and depth, with a canonical SHA-256
            hash. Import verifies that hash and recomputes the result. A modified
            file with a new hash can still be authored by anyone. Venue data is
            not signed or authenticated by this receipt.
          </p>
          <p>
            Live snapshots expire after 30 seconds. Historical replay remains
            historical. Your positions are stored only when you save; exporting
            reveals the inputs to whoever receives the file.
          </p>
          <a
            href="https://pacifica.gitbook.io/docs/api-documentation/api/rest-api/markets/get-orderbook"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-signal hover:underline"
          >
            Pacifica public data documentation
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        </Modal>
      )}
      {modal === "glossary" && (
        <Modal title="Terms, in plain language." onClose={() => setModal(null)}>
          <dl className="grid gap-3">
            {[
              ["bps (basis points)", "One hundredth of a percent. 80 bps = 0.8%."],
              ["Slippage limit", "The worst price you accept, as a distance from the stressed midpoint. Levels beyond it are not used."],
              ["Isolated position", "A position with its own margin. Losses cannot draw on the rest of your account."],
              ["Visible depth / levels", "Resting orders you could sell into (bids) or buy from (asks). Pacifica's public book exposes only the top levels (10 per side in current snapshots); deeper or hidden liquidity is not seen here."],
              ["Liquidity removed", "A stress test: that share of every visible level is assumed to disappear before you exit."],
              ["Stressed exit coverage", "How much of your requested exit fills within the slippage limit after the price and liquidity shocks."],
              ["Depth budget", "How much visible depth can vanish before this exit stops filling completely."],
              ["Largest single order that fully fills", "The biggest reduction that fills in one go within your limit and passes Pacifica's order size rules."],
              ["Mark vs midpoint", "Mark is the venue's risk price; midpoint is halfway between the best bid and ask. Risk uses mark; fills walk the book from the midpoint."],
              ["Maintenance", "The minimum equity the venue requires to keep the position open. Below it, liquidation can start."],
              ["Margin headroom", "Modeled equity left above maintenance after the shock and exit costs. Negative means the model is past the threshold."],
              ["Equity ratio", "Remaining equity divided by the remaining position's notional value."],
              ["Proportional release / retained equity", "Two assumptions for what happens to margin after a partial close: released pro rata, or kept on the position. The venue's actual rule isn't verified here."],
              ["IOC draft", "Immediate-or-cancel order fields for planning only. Nothing is signed or sent."],
            ].map(([term, def]) => (
              <div key={term} className="rounded-xl border border-line bg-sunken px-3.5 py-3">
                <dt className="font-medium text-fg">{term}</dt>
                <dd className="mt-0.5">{def}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
      {modal === "assumptions" && (
        <Modal title="Make the assumptions yours." onClose={closeModal}>
          <p>
            Synthetic fixtures use illustrative assumptions. A complete live
            snapshot supplies mark price, maintenance from market max leverage,
            tick/lot sizes, published order bounds and taker fees. Custom rates
            remain available as explicit overrides.
          </p>
          {book.venue && (
            <label className="field assumption-mode grid gap-1.5" htmlFor="risk-mode">
              <Label>Risk rate source</Label>
              <select
                id="risk-mode"
                className="control"
                value={input.riskMode === "custom" ? "custom" : "venue"}
                onChange={(e) => changed("riskMode", e.target.value)}
              >
                <option value="venue">{venueName} published rates</option>
                <option value="custom">Custom scenario rates</option>
              </select>
            </label>
          )}
          {book.venue && input.riskMode !== "custom" && (
            <div className="venue-override-note rounded-lg border border-line bg-sunken px-3 py-2.5 text-xs">
              Active maintenance: {num(venueMaintenancePct(book.venue), 3)}%. Active
              taker fee: {num(book.venue.feeBps, 3)} bps. Switch to custom rates to
              override them.
            </div>
          )}
          <div className="assumption-grid grid gap-4 sm:grid-cols-2">
            {book.venue && (
              <Field
                id="funding-hours"
                label="Hourly funding payments before exit"
                value={input.fundingHours ?? 0}
                min={0}
                max={24}
                step={1}
                suffix="hours"
                onChange={(v) => numeric("fundingHours", v)}
              />
            )}
            <Field
              id="slippage"
              label="Slippage limit"
              value={input.slippageBps}
              min={0}
              max={1000}
              suffix="bps"
              onChange={(v) => numeric("slippageBps", v)}
            />
            <Field
              id="fee"
              label="Taker fee"
              value={book.venue && input.riskMode !== "custom" ? book.venue.feeBps : input.feeBps}
              min={0}
              max={100}
              suffix="bps"
              onChange={(v) => numeric("feeBps", v)}
              disabled={!!book.venue && input.riskMode !== "custom"}
            />
            <Field
              id="maintenance"
              label="Maintenance ratio"
              value={book.venue && input.riskMode !== "custom" ? venueMaintenancePct(book.venue) : input.maintenancePct}
              min={0.1}
              max={50}
              suffix="%"
              onChange={(v) => numeric("maintenancePct", v)}
              disabled={!!book.venue && input.riskMode !== "custom"}
            />
            <Field
              id="target"
              label="Target equity ratio"
              value={input.targetPct}
              min={1}
              max={100}
              suffix="%"
              onChange={(v) => numeric("targetPct", v)}
            />
          </div>
          <p className="text-xs text-faint">
            Imported collateral is the current allocated isolated margin. Settled
            funding is not charged again. Future funding and post-close equity
            allocation are scenario controls in the venue check. These outputs do
            not certify execution or account safety.
          </p>
          <Button variant="primary" className="w-full sm:w-auto" onClick={() => setModal(null)}>
            Apply assumptions
          </Button>
        </Modal>
      )}
      {modal === "position" && (
        <Modal title="Read a public position." onClose={closeModal}>
          <p>
            Read isolated positions in any Pacifica perpetual market by
            Solana public address. No connection or signature is needed. The
            address is sent to Pacifica’s public API.
          </p>
          <form onSubmit={importPositions} className="grid gap-3">
            <label className="field grid gap-1.5">
              <Label>Solana public address</Label>
              <input
                className="address-input control font-mono text-[13px]"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setPositions(null);
                }}
                disabled={positionLoading}
                placeholder="Enter a public wallet address"
                required
                autoComplete="off"
                spellCheck="false"
              />
            </label>
            <Button variant="primary" disabled={positionLoading}>
              {positionLoading && <LoaderCircle className="animate-spin" />}
              {positionLoading ? "Reading positions…" : "Read public positions"}
            </Button>
          </form>
          {notice?.error && (
            <p role="alert" className="inline-error rounded-lg border border-danger/25 bg-danger-soft px-3 py-2.5 text-[#ffc4bc]">
              {notice.message}
            </p>
          )}
          {positions &&
            (positions.length ? (
              <div className="position-results grid gap-2">
                {positions.map((p, i) => (
                  <button
                    className="position-result flex items-center justify-between gap-3 rounded-xl border border-line bg-sunken px-4 py-3 text-left transition-colors hover:border-signal/40 hover:bg-raised"
                    key={i}
                    onClick={() => choosePosition(p)}
                  >
                    <strong className="font-medium capitalize text-fg">
                      {p.symbol} · {p.side}
                    </strong>
                    <span className="font-mono text-xs">
                      {num(p.quantity)} units · {money(p.collateral)} allocated
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="empty-inline rounded-xl border border-dashed border-line-strong p-4">
                <h3 className="font-semibold text-fg">No supported isolated positions.</h3>
                <p className="mt-1">
                  Cross-margin accounts and other markets are excluded. Enter a
                  scenario manually to continue.
                </p>
              </div>
            ))}
          <p className="text-xs text-faint">
            Import reads size, entry, current allocated margin, reported
            liquidation price and the account’s taker fee. The venue check
            compares the isolated liquidation formula with that reference.
            Whole-account cross equity is not used for an isolated position.
          </p>
        </Modal>
      )}
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
