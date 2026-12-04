import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  compareReductions,
  createReceipt,
  defaultInput,
  ENGINE_VERSION,
  isStale,
  MARKETS,
  rehearse,
  syntheticBook,
  verifyReceipt,
} from "./engine.js";
import { fetchBook, fetchPositions } from "./api.js";
import "./style.css";
import "./readability.css";

const money = (n, digits = 0) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: digits,
  }).format(n);
const num = (n, digits = Math.abs(n) > 0 && Math.abs(n) < 0.01 ? 8 : 2) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(n);
const pct = (n) => `${num(n, 1)}%`;
const storageKey = "exitweft.rehearsals.v1";
function Icon({ name, size = 18, ...rest }) {
  const paths = {
    refresh: (
      <>
        <path d="M20 7v5h-5M4 17v-5h5" />
        <path d="M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1" />
      </>
    ),
    download: (
      <>
        <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
      </>
    ),
    upload: (
      <>
        <path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6m0-10v1" />
      </>
    ),
    save: (
      <>
        <path d="M5 3h12l4 4v14H3V3h2Zm2 0v6h10V3M7 21v-8h10v8" />
      </>
    ),
    book: (
      <>
        <path d="M4 4h7a3 3 0 0 1 3 3v14a5 5 0 0 0-4-2H4V4Zm16 0h-3M14 21a5 5 0 0 1 4-2h2V4" />
      </>
    ),
    sliders: (
      <>
        <path d="M4 6h6m4 0h6M4 12h12m4 0h0M4 18h2m4 0h10" />
        <circle cx="12" cy="6" r="2" />
        <circle cx="18" cy="12" r="2" />
        <circle cx="8" cy="18" r="2" />
      </>
    ),
    wallet: (
      <>
        <path d="M20 8V4H4a2 2 0 0 0 0 4h16v12H4a2 2 0 0 1-2-2V6m18 7h-5v4h5" />
      </>
    ),
    alert: (
      <>
        <path d="m12 3 10 18H2L12 3Zm0 6v5m0 3v1" />
      </>
    ),
    trash: (
      <>
        <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7" />
      </>
    ),
    external: (
      <>
        <path d="M14 3h7v7m0-7L10 14M10 3H3v18h18v-7" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {paths[name] || paths.info}
    </svg>
  );
}

function Modal({ title, children, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-head">
        <h2 id="dialog-title">{title}</h2>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="Close dialog"
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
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
}) {
  return (
    <label className="field" htmlFor={id}>
      <span>{label}</span>
      <span className="input-wrap">
        <input
          id={id}
          type="number"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(e.target.value)}
          required
        />
        <span>{suffix}</span>
      </span>
    </label>
  );
}

function DepthChart({ result, input, book }) {
  const [small, setSmall] = useState(
    () => window.matchMedia("(max-width: 700px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(max-width: 700px)");
    const update = () => setSmall(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const { levels, exit, stressMark } = result;
  const raw = input.side === "long" ? book.bids : book.asks;
  const total = raw.reduce((s, l) => s + l.size, 0);
  const maxY = Math.max(total, exit.requested) * 1.13;
  const xMax =
    Math.max(
      ...levels.map((l) => Math.abs(l.price / stressMark - 1) * 10000),
      1,
    ) * 1.08;
  const left = small ? 48 : 60,
    top = 18,
    width = small ? 282 : 590,
    height = small ? 180 : 210,
    bottom = top + height;
  const x = (l) =>
    left + ((Math.abs(l.price / stressMark - 1) * 10000) / xMax) * width;
  const y = (q) => bottom - (q / maxY) * height;
  const path = (items) => {
    let cumulative = 0,
      d = `M ${left} ${bottom}`;
    items.forEach((l, i) => {
      const px = x(levels[i]);
      d += ` H ${px} V ${y((cumulative += l.size))}`;
    });
    return d + ` H ${left + width} V ${bottom} Z`;
  };
  const limitX = Math.min(
    left + width,
    left + (input.slippageBps / xMax) * width,
  );
  return (
    <svg
      className="depth-chart"
      viewBox={small ? "0 0 360 250" : "0 0 720 280"}
      role="img"
      aria-label={`Cumulative visible exit depth. Requested ${num(exit.requested)} ${input.symbol}; fillable ${num(exit.filled)} ${input.symbol} after ${input.removedPct}% liquidity removal.`}
    >
      <defs>
        <pattern
          id="hatch"
          patternUnits="userSpaceOnUse"
          width="7"
          height="7"
          patternTransform="rotate(35)"
        >
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="7"
            stroke="#c6d2d2"
            strokeOpacity=".13"
            strokeWidth="2"
          />
        </pattern>
      </defs>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line
            x1={left}
            x2={left + width}
            y1={y(maxY * f)}
            y2={y(maxY * f)}
            className="chart-grid"
          />
          <text
            x={left - 10}
            y={y(maxY * f) + 4}
            textAnchor="end"
            className="chart-label"
          >
            {small && maxY * f >= 1000
              ? `${num((maxY * f) / 1000, 1)}k`
              : num(maxY * f, 0)}
          </text>
        </g>
      ))}
      <path
        d={path(raw)}
        fill="url(#hatch)"
        stroke="#627074"
        strokeWidth="1.2"
        strokeDasharray="4 4"
      />
      <path
        d={path(levels)}
        fill="#b6f16e"
        fillOpacity=".13"
        stroke="#b6f16e"
        strokeWidth="2"
      />
      <line
        x1={left}
        x2={left + width}
        y1={y(exit.requested)}
        y2={y(exit.requested)}
        stroke="#f2b06e"
        strokeWidth="1.3"
        strokeDasharray="5 5"
      />
      <rect
        x={left + width - 139}
        y={Math.max(0, y(exit.requested) - 22)}
        width="141"
        height="20"
        fill="#171f21"
      />
      <text
        x={left + width}
        y={Math.max(14, y(exit.requested) - 7)}
        textAnchor="end"
        fill="#f2b06e"
        className="chart-label"
      >
        Requested {num(exit.requested, 1)}
      </text>
      {input.slippageBps < xMax && (
        <line
          x1={limitX}
          x2={limitX}
          y1={top}
          y2={bottom}
          stroke="#e2a3a0"
          strokeDasharray="3 4"
        />
      )}
      {[0, 1, 2, 3, 4].map((i) => (
        <text
          key={i}
          x={left + (width * i) / 4}
          y={bottom + 23}
          textAnchor="middle"
          className="chart-label"
        >
          {num((xMax * i) / 4, 1)}
        </text>
      ))}
      <text x={left} y="12" className="chart-label">
        {input.symbol}
      </text>
      <text
        x={left + width / 2}
        y={small ? 246 : 274}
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

function App() {
  const [input, setInput] = useState(defaultInput);
  const [book, setBook] = useState(() => syntheticBook());
  const [tab, setTab] = useState("rehearsal");
  const [modal, setModal] = useState(null);
  const [notice, setNotice] = useState(null);
  const [loading, setLoading] = useState(false);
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
  const [importedBook, setImportedBook] = useState(false);
  const [saving, setSaving] = useState(false);
  const [positionExpanded, setPositionExpanded] = useState(false);
  const [address, setAddress] = useState("");
  const [positions, setPositions] = useState(null);
  const [positionLoading, setPositionLoading] = useState(false);
  const fileRef = useRef();
  const requestRef = useRef(0);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const analysis = useMemo(() => {
    try {
      return {
        result: rehearse(input, book),
        comparisons: compareReductions(input, book),
      };
    } catch (e) {
      return { error: e.message };
    }
  }, [input, book]);
  const result = analysis.result;
  const stale = isStale(book, now);
  const needsRefresh = stale || (importedBook && book.source === "pacifica");
  const changed = (key, value) => {
    setInput((old) => ({ ...old, [key]: value }));
    setReplay(null);
  };
  const numeric = (key, value) =>
    changed(key, value === "" ? "" : Number(value));
  const tell = (message, error = false) => setNotice({ message, error });
  const setMarket = (symbol) => {
    requestRef.current++;
    setLoading(false);
    setBook(syntheticBook(symbol));
    setImportedBook(false);
    setInput(defaultInput(symbol));
    setReplay(null);
    setNotice(null);
  };
  const fixture = () => {
    requestRef.current++;
    setLoading(false);
    setBook(syntheticBook(input.symbol));
    setImportedBook(false);
    setInput(defaultInput(input.symbol));
    setReplay(null);
    tell("Synthetic scenario loaded. No live market prices are shown.");
  };

  async function refresh(symbol = input.symbol) {
    const id = ++requestRef.current;
    setLoading(true);
    setNotice(null);
    try {
      const next = await fetchBook(symbol);
      if (id !== requestRef.current) return;
      setBook(next);
      setImportedBook(false);
      setReplay(null);
      tell(
        "Public venue snapshot loaded. Position inputs remain yours to review.",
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
    try {
      const verified = await verifyReceipt(receipt);
      requestRef.current++;
      setLoading(false);
      setBook(verified.book);
      setImportedBook(true);
      setInput(verified.input);
      setReplay(verified.sha256);
      setTab("rehearsal");
      tell(
        "Integrity verified and results recomputed. This is a historical replay, not a fresh quote.",
      );
    } catch (e) {
      tell(e.message, true);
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
    setPositionLoading(true);
    setPositions(null);
    setNotice(null);
    try {
      setPositions(await fetchPositions(address.trim()));
    } catch (e) {
      tell(e.message, true);
    } finally {
      setPositionLoading(false);
    }
  }

  async function choosePosition(position) {
    setModal(null);
    setPositionLoading(false);
    setInput({
      ...defaultInput(position.symbol),
      symbol: position.symbol,
      side: position.side,
      quantity: position.quantity,
      entry: position.entry,
      collateral: position.collateral,
    });
    setBook(syntheticBook(position.symbol));
    setImportedBook(false);
    setReplay(null);
    setTab("rehearsal");
    const liveLoaded = await refresh(position.symbol);
    if (liveLoaded)
      tell(
        `Isolated position imported. Review collateral against venue equity; accrued funding (${money(position.funding, 2)}) is not separately applied.`,
        false,
      );
  }

  const verdict =
    result?.status === "breached"
      ? "Model threshold breached"
      : result?.exit.reason === "price-limit"
        ? "Your exit reaches its price limit."
        : result?.exit.reason === "depth-and-limit"
          ? "Depth and price limit constrain the exit."
          : result?.status === "partial"
            ? "Your exit runs out of depth."
            : "Exit fits the visible book.";
  return (
    <>
      <a href="#workspace" className="skip-link">
        Skip to rehearsal
      </a>
      <header className="topbar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setTab("rehearsal");
          }}
          aria-label="Exitweft home"
        >
          <img src="/mark.svg" alt="" width="31" height="31" />
          <span>
            exitweft<span className="brand-period">.</span>
          </span>
        </a>
        <span className="product-label">THE EXIT REHEARSAL DESK</span>
        <div className="header-end">
          <span className="chain-label">
            <svg width="17" height="14" viewBox="0 0 17 14" aria-hidden="true">
              <path
                d="M3 1h14l-3 3H0Zm-3 5h14l3 3H3Zm3 5h14l-3 3H0Z"
                fill="currentColor"
              />
            </svg>
            Built for Solana
          </span>
          <button
            className="button quiet compact"
            onClick={() => setModal("method")}
          >
            <Icon name="book" />
            How it works
          </button>
        </div>
      </header>
      <main>
        <section className="intro">
          <div>
            <div className="eyebrow">
              <span className="tiny-cross">+</span> BEFORE THE NEXT VOLATILE
              MINUTE
            </div>
            <h1>
              Rehearse the exit<span>.</span>
            </h1>
            <p>
              Price is only half the risk. Find out what happens
              <br className="desktop-break" /> when the liquidity you need
              disappears.
            </p>
          </div>
          <div className="intro-note">
            <div className="thread-symbol" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
            <p>
              One position. A thinner book.
              <br />
              <strong>A clearer way out.</strong>
            </p>
          </div>
        </section>

        <nav className="workspace-nav" aria-label="Workspace">
          <div className="tab-group">
            <button
              className={tab === "rehearsal" ? "tab active" : "tab"}
              onClick={() => setTab("rehearsal")}
            >
              <Icon name="sliders" />
              Rehearsal
            </button>
            <button
              className={tab === "saved" ? "tab active" : "tab"}
              onClick={() => setTab("saved")}
            >
              <Icon name="save" />
              Saved rehearsals <span className="count">{saved.length}</span>
            </button>
          </div>
          <button
            className="text-button"
            onClick={() => fileRef.current.click()}
          >
            <Icon name="upload" size={15} />
            Import rehearsal
          </button>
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
            className={`notice ${notice.error ? "error" : ""}`}
          >
            <Icon name={notice.error ? "alert" : "check"} />
            <span>{notice.message}</span>
            <button
              className="icon-button"
              aria-label="Dismiss message"
              onClick={() => setNotice(null)}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        )}

        {tab === "saved" ? (
          <section id="workspace" className="saved-view">
            <div className="section-heading">
              <div>
                <div className="eyebrow">YOUR LOCAL NOTEBOOK</div>
                <h2>Every scenario, replayable.</h2>
              </div>
              <span className="muted">
                Stored only in this browser · up to 8
              </span>
            </div>
            {!saved.length ? (
              <div className="empty-state">
                <Icon name="book" size={36} />
                <h3>A quiet notebook. For now.</h3>
                <p>
                  Save a rehearsal to revisit its position, book, and
                  assumptions.
                </p>
                <button
                  className="button primary"
                  onClick={() => setTab("rehearsal")}
                >
                  Create a rehearsal
                </button>
              </div>
            ) : (
              <div className="saved-list">
                {saved.map((r, i) => (
                  <article className="saved-row" key={i}>
                    <div>
                      <strong>
                        {MARKETS.includes(r?.payload?.input?.symbol)
                          ? r.payload.input.symbol
                          : "Unknown"}{" "}
                        ·{" "}
                        {r?.payload?.input?.side === "short" ? "Short" : "Long"}
                      </strong>
                      <p>
                        {Number.isFinite(r?.payload?.createdAt)
                          ? new Date(r.payload.createdAt).toLocaleString()
                          : "Unrecognized receipt"}{" "}
                        ·{" "}
                        {r?.payload?.book?.source === "pacifica"
                          ? "Venue snapshot"
                          : "Synthetic fixture"}
                      </p>
                    </div>
                    <code>
                      {typeof r?.sha256 === "string"
                        ? r.sha256.slice(0, 12)
                        : "Invalid hash"}
                    </code>
                    <button
                      className="button secondary compact"
                      onClick={() => loadReceipt(r)}
                    >
                      Verify & replay
                    </button>
                    <button
                      className="icon-button"
                      aria-label={`Delete rehearsal ${i + 1}`}
                      onClick={() => {
                        try {
                          const next = saved.filter((_, index) => index !== i);
                          localStorage.setItem(
                            storageKey,
                            JSON.stringify(next),
                          );
                          setSaved(next);
                        } catch {
                          tell("Browser storage is unavailable.", true);
                        }
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : (
          <section id="workspace" className="workspace">
            <aside
              className={`position-panel ${positionExpanded ? "expanded" : "collapsed"}`}
            >
              <div className="panel-heading">
                <div>
                  <h2>Your position</h2>
                  <p className="mobile-position-summary">
                    {num(Number(input.quantity) || 0)} {input.symbol} ·{" "}
                    {input.side} · isolated
                  </p>
                </div>
                <span className="overline">ISOLATED</span>
                <button
                  className="text-button mobile-position-toggle"
                  aria-expanded={positionExpanded}
                  onClick={() => setPositionExpanded(!positionExpanded)}
                >
                  {positionExpanded ? "Done" : "Edit position"}
                  <Icon name="sliders" size={16} />
                </button>
              </div>
              <button
                className="button secondary import-position"
                onClick={() => {
                  setModal("position");
                  setPositions(null);
                }}
              >
                <Icon name="wallet" />
                Import public position
              </button>
              <div className="or-divider">
                <span>or enter a scenario</span>
              </div>
              <label className="field market-select">
                <span>Market</span>
                <select
                  aria-label="Market"
                  value={input.symbol}
                  onChange={(e) => setMarket(e.target.value)}
                >
                  {MARKETS.map((s) => (
                    <option key={s} value={s}>
                      {s}–PERP
                    </option>
                  ))}
                </select>
              </label>
              <div
                className="segmented"
                role="group"
                aria-label="Position side"
              >
                <button
                  aria-pressed={input.side === "long"}
                  className={input.side === "long" ? "selected" : ""}
                  onClick={() => changed("side", "long")}
                >
                  Long
                </button>
                <button
                  aria-pressed={input.side === "short"}
                  className={input.side === "short" ? "selected short" : ""}
                  onClick={() => changed("side", "short")}
                >
                  Short
                </button>
              </div>
              <Field
                id="quantity"
                label="Position size"
                value={input.quantity}
                min={0.000001}
                onChange={(v) => numeric("quantity", v)}
                suffix={input.symbol}
              />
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
                label="Allocated collateral"
                value={input.collateral}
                onChange={(v) => numeric("collateral", v)}
                suffix="USD"
              />
              <div className="position-summary">
                <span>Entry notional</span>
                <strong>
                  {typeof input.quantity === "number" &&
                  typeof input.entry === "number"
                    ? money(input.quantity * input.entry)
                    : "—"}
                </strong>
                <span>Entry leverage</span>
                <strong>
                  {input.collateral > 0
                    ? `${num((input.quantity * input.entry) / input.collateral, 1)}×`
                    : "—"}
                </strong>
              </div>
              <div className="side-note">
                <Icon name="info" size={16} />
                <p>
                  A hypothetical isolated position. Cross-margin, other
                  positions, funding and liquidation fees are excluded.
                </p>
              </div>
              <button
                className="text-button assumptions-link"
                onClick={() => setModal("assumptions")}
              >
                Review model assumptions
                <Icon name="sliders" size={15} />
              </button>
            </aside>
            <div className="analysis-panel">
              <div className="market-bar">
                <div className="market-identity">
                  <span className="market-token">
                    {input.symbol === "SOL"
                      ? "◎"
                      : input.symbol === "BTC"
                        ? "₿"
                        : "Ξ"}
                  </span>
                  <div>
                    <strong>{input.symbol}–PERP</strong>
                    <span>Pacifica · Solana</span>
                  </div>
                </div>
                <div className="market-price">
                  <strong>{result ? money(result.mid, 2) : "—"}</strong>
                  <span>Book midpoint</span>
                </div>
                <div
                  className={`source-label ${importedBook || book.source === "synthetic" ? "fixture" : stale ? "stale" : "live"}`}
                >
                  <span className="source-dot" />
                  {replay
                    ? "Historical replay"
                    : importedBook
                      ? "Imported snapshot"
                      : book.source === "synthetic"
                        ? "Synthetic fixture"
                        : stale
                          ? "Snapshot stale"
                          : "Venue snapshot"}
                </div>
                <button
                  className={`button secondary compact refresh ${loading ? "loading" : ""}`}
                  disabled={loading}
                  onClick={() => refresh()}
                >
                  <Icon name="refresh" />
                  {loading ? "Fetching…" : "Refresh live"}
                </button>
              </div>
              <div className="source-detail">
                {book.source === "synthetic" ? (
                  <>
                    <span>
                      Illustrative prices and depth. Not a live quote.
                    </span>
                    <button className="text-button" onClick={fixture}>
                      Reset fixture
                    </button>
                  </>
                ) : (
                  <>
                    <span>
                      {importedBook ? "Receipt timestamp" : "Venue time"}{" "}
                      {new Date(book.timestamp).toLocaleTimeString()} ·{" "}
                      {Math.max(0, Math.floor((now - book.timestamp) / 1000))}s
                      old · visible levels only
                    </span>
                    <button className="text-button" onClick={fixture}>
                      Use fixture
                    </button>
                  </>
                )}
              </div>
              {analysis.error ? (
                <div className="invalid-state" role="alert">
                  <Icon name="alert" size={32} />
                  <h3>Review your position inputs</h3>
                  <p>{analysis.error}</p>
                  <p>The model will update when the inputs are valid.</p>
                </div>
              ) : (
                <>
                  <div className="proof-grid">
                    <div className="depth-panel">
                      <div className="section-heading">
                        <div>
                          <div className="eyebrow">THE LIQUIDITY TEST</div>
                          <h2>Can the book take your exit?</h2>
                        </div>
                        <button
                          className="icon-button"
                          onClick={() => setModal("method")}
                          aria-label="Explain depth chart"
                        >
                          <Icon name="info" />
                        </button>
                      </div>
                      <div className="chart-legend">
                        <span>
                          <i className="legend-line original" />
                          Original visible depth
                        </span>
                        <span>
                          <i className="legend-line retained" />
                          After liquidity shock
                        </span>
                      </div>
                      <DepthChart result={result} input={input} book={book} />
                      <div className="chart-caption">
                        <span>
                          <Icon name="book" size={14} />
                          {book.bids.length} bid / {book.asks.length} ask levels
                        </span>
                        <span>No replenishment assumed</span>
                      </div>
                    </div>
                    <div
                      className={`verdict-panel ${result.status}`}
                      aria-live="polite"
                      aria-atomic="true"
                    >
                      <div className="eyebrow">STRESSED EXIT COVERAGE</div>
                      <div className="coverage-number" data-testid="coverage">
                        {num(result.exit.coveragePct, 1)}
                        <span>%</span>
                      </div>
                      <div className="coverage-track">
                        <span
                          style={{ width: `${result.exit.coveragePct}%` }}
                        />
                      </div>
                      <h3>{verdict}</h3>
                      <p>
                        {result.breachedBefore
                          ? "Equity is already at or below the model maintenance threshold before the exit. Execution cannot be assumed."
                          : !result.exit.complete
                            ? `${num(result.exit.unfilled)} ${input.symbol} of your requested exit has no fill within the visible book and price limit.`
                            : `${num(result.exit.filled)} ${input.symbol} fits within the visible levels and your price limit. Actual execution can differ.`}
                      </p>
                      <div className="fill-constraint">
                        <span>{input.slippageBps} bps limit</span>
                        <strong>
                          {result.exit.reason === "depth-and-limit"
                            ? "Depth + price limit reached"
                            : result.exit.reason === "price-limit"
                              ? "Price limit reached"
                              : result.exit.reason === "no-liquidity"
                                ? "No remaining liquidity"
                                : result.exit.reason === "visible-depth"
                                  ? "Visible depth exhausted"
                                  : "Within visible depth"}
                        </strong>
                      </div>
                      <dl className="verdict-stats">
                        <div>
                          <dt>Requested exit</dt>
                          <dd>
                            {num(result.exit.requested)} {input.symbol}
                          </dd>
                        </div>
                        <div>
                          <dt>Modeled fill</dt>
                          <dd>
                            {num(result.exit.filled)} {input.symbol}
                          </dd>
                        </div>
                        <div>
                          <dt>Average fill</dt>
                          <dd>
                            {result.exit.average === null
                              ? "No fill"
                              : money(result.exit.average, 2)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                  <div className="scenario-panel">
                    <div className="scenario-heading">
                      <h2>Turn up the pressure.</h2>
                      <span>Changes recalculate instantly</span>
                    </div>
                    <div className="scenario-controls">
                      <label className="range-field" htmlFor="shock">
                        <span>
                          Adverse price move
                          <strong>
                            {input.side === "long" ? "−" : "+"}
                            {input.shockPct}%
                          </strong>
                        </span>
                        <input
                          id="shock"
                          type="range"
                          min="0"
                          max="30"
                          step="0.5"
                          value={input.shockPct}
                          onChange={(e) => numeric("shockPct", e.target.value)}
                          style={{
                            "--progress": `${(input.shockPct / 30) * 100}%`,
                          }}
                        />
                        <span className="range-extents">
                          <span>0%</span>
                          <span>30%</span>
                        </span>
                      </label>
                      <label className="range-field" htmlFor="liquidity">
                        <span>
                          Liquidity removed<strong>{input.removedPct}%</strong>
                        </span>
                        <input
                          id="liquidity"
                          type="range"
                          min="0"
                          max="100"
                          step="5"
                          value={input.removedPct}
                          onChange={(e) =>
                            numeric("removedPct", e.target.value)
                          }
                          style={{ "--progress": `${input.removedPct}%` }}
                        />
                        <span className="range-extents">
                          <span>Full book</span>
                          <span>No liquidity</span>
                        </span>
                      </label>
                      <label className="range-field" htmlFor="reduction">
                        <span>
                          Reduce position by<strong>{input.closePct}%</strong>
                        </span>
                        <input
                          id="reduction"
                          type="range"
                          min="1"
                          max="100"
                          step="1"
                          value={input.closePct}
                          onChange={(e) => numeric("closePct", e.target.value)}
                          style={{ "--progress": `${input.closePct}%` }}
                        />
                        <span className="range-extents">
                          <span>1%</span>
                          <span>Full close</span>
                        </span>
                      </label>
                    </div>
                    <p className="depth-budget">
                      <strong>Depth budget: </strong>
                      {result.liquidityCliffPct === null ? (
                        "Even the original visible book cannot cover the requested exit within this price limit."
                      ) : (
                        <>
                          Removing more than{" "}
                          <strong>{pct(result.liquidityCliffPct)}</strong> of
                          the original visible depth makes this requested exit
                          partial.
                        </>
                      )}
                    </p>
                  </div>
                  <div className="metrics-strip">
                    <div>
                      <span>Stressed midpoint</span>
                      <strong>{money(result.stressMark, 2)}</strong>
                      <small>After {input.shockPct}% adverse move</small>
                    </div>
                    <div>
                      <span>Exit friction</span>
                      <strong>
                        {money(result.exit.slippageCost + result.fees, 2)}
                      </strong>
                      <small>Slippage + {input.feeBps} bps fee on fill</small>
                    </div>
                    <div>
                      <span>Remaining position</span>
                      <strong>
                        {num(result.remaining)} <em>{input.symbol}</em>
                      </strong>
                      <small>{money(result.remainingNotional)} exposure</small>
                    </div>
                    <div>
                      <span>Model margin headroom</span>
                      <strong
                        className={result.buffer > 0 ? "positive" : "negative"}
                      >
                        {money(result.buffer)}
                      </strong>
                      <small>Equity less assumed maintenance</small>
                    </div>
                  </div>
                  <section className="comparison-panel">
                    <div className="section-heading">
                      <div>
                        <div className="eyebrow">COMPARE YOUR OPTIONS</div>
                        <h2>Less exposure. How much less?</h2>
                      </div>
                      <span className="table-note">
                        Same shock · {input.targetPct}% equity ratio target
                      </span>
                    </div>
                    <div
                      className="table-scroll"
                      tabIndex="0"
                      role="region"
                      aria-label="Reduction comparison table, scroll horizontally for all columns"
                    >
                      <table>
                        <thead>
                          <tr>
                            <th>Reduction</th>
                            <th>Exit filled</th>
                            <th>Remaining size</th>
                            <th>Equity ratio</th>
                            <th>Extra collateral to target</th>
                          </tr>
                        </thead>
                        <tbody>
                          {analysis.comparisons.map(
                            ({ closePct, result: r }) => (
                              <tr
                                key={closePct}
                                className={
                                  input.closePct === closePct
                                    ? "selected-row"
                                    : ""
                                }
                              >
                                <td>
                                  <button
                                    className="reduction-button"
                                    onClick={() =>
                                      changed("closePct", closePct)
                                    }
                                    aria-label={`Compare ${closePct}% reduction`}
                                  >
                                    {closePct === 100
                                      ? "Full close"
                                      : `Trim ${closePct}%`}
                                    {input.closePct === closePct && (
                                      <span className="row-marker">
                                        Selected
                                      </span>
                                    )}
                                  </button>
                                </td>
                                <td>
                                  <span
                                    className={
                                      !r.exit.complete
                                        ? "warning-text"
                                        : "positive"
                                    }
                                  >
                                    {pct(r.exit.coveragePct)}
                                  </span>
                                </td>
                                <td>
                                  {num(r.remaining)} {input.symbol}
                                </td>
                                <td>
                                  {r.equityRatio === null
                                    ? "Closed"
                                    : pct(r.equityRatio)}
                                </td>
                                <td>
                                  {money(r.topUp)}
                                  <span className="subtle-tag">
                                    {r.breachedBefore
                                      ? "Threshold breached"
                                      : !r.exit.complete
                                        ? "Partial exit"
                                        : r.topUp === 0
                                          ? "Target met in model"
                                          : "Below target"}
                                  </span>
                                </td>
                              </tr>
                            ),
                          )}
                        </tbody>
                      </table>
                    </div>
                    <p className="comparison-note">
                      Collateral targets use the actual modeled fill, including
                      partial fills. Adding collateral does not create exit
                      liquidity.
                    </p>
                  </section>
                </>
              )}
              <div className="report-bar">
                <div>
                  <Icon name={replay ? "check" : "save"} />
                  <span>
                    {replay ? (
                      <>
                        Verified replay <code>{replay.slice(0, 12)}</code>
                      </>
                    ) : (
                      <>
                        Keep the inputs. Replay the outcome.
                        <small>Private to this device until you export.</small>
                      </>
                    )}
                  </span>
                </div>
                <div className="report-actions">
                  <button
                    className="button secondary compact"
                    disabled={!result || needsRefresh || !!replay || saving}
                    onClick={() => save(true)}
                  >
                    <Icon name="download" />
                    Export JSON
                  </button>
                  <button
                    className="button primary compact"
                    disabled={!result || needsRefresh || !!replay || saving}
                    onClick={() => save()}
                  >
                    <Icon name="save" />
                    {saving ? "Saving…" : "Save rehearsal"}
                  </button>
                </div>
              </div>
              {(needsRefresh || replay) && (
                <p className="save-hint">
                  {replay
                    ? "Historical replay is read-only. Change an assumption to start a new scenario; venue data must be refreshed."
                    : importedBook && book.source === "pacifica"
                      ? "Imported venue data is not authenticated. Refresh live data before saving a new rehearsal."
                      : "Snapshot is older than 30 seconds. Refresh live data to save or export a new rehearsal."}
                </p>
              )}
            </div>
          </section>
        )}
        <footer>
          <div>
            <img src="/mark.svg" width="18" height="18" alt="" />
            <span>Rehearse the exit. Keep your judgment.</span>
          </div>
          <span>Read-only · No wallet signatures · {ENGINE_VERSION}</span>
          <button className="text-button" onClick={() => setModal("method")}>
            Model & limitations
            <Icon name="info" size={14} />
          </button>
        </footer>
      </main>
      {modal === "method" && (
        <Modal
          title="A rehearsal, with the seams visible."
          onClose={() => setModal(null)}
        >
          <div className="method-content">
            <p className="dialog-lead">
              A quoted price says little about how much you can exit. Exitweft
              puts the visible book next to your position.
            </p>
            <ol>
              <li>
                <strong>Set one isolated position.</strong>
                <p>
                  Use a synthetic scenario, enter your own inputs, or read a
                  supported public Pacifica position.
                </p>
              </li>
              <li>
                <strong>Shock price and depth together.</strong>
                <p>
                  Move the book against your position and remove a percentage of
                  every level. A long sells into bids; a short buys asks.
                </p>
              </li>
              <li>
                <strong>Walk the remaining levels.</strong>
                <p>
                  Fill best price first, within your slippage limit. Report
                  every unfilled unit. Assume no new orders or hidden depth.
                </p>
              </li>
              <li>
                <strong>Recompute residual risk.</strong>
                <p>
                  Deduct slippage and taker fees from stressed equity. Compare
                  residual exposure against your maintenance and equity-ratio
                  assumptions.
                </p>
              </li>
            </ol>
            <div className="method-warning">
              <Icon name="alert" />
              <p>
                The book midpoint is not an oracle. This single-market model
                excludes cross-margin, funding accrual, liquidation costs,
                latency and market reaction. It does not reproduce Pacifica’s
                risk engine. A threshold breach invalidates assumptions of an
                orderly exit.
              </p>
            </div>
            <h3>Receipts prove integrity, not truth.</h3>
            <p>
              Exports include complete inputs and depth, with a canonical
              SHA-256 hash. Import verifies that hash and recomputes the result.
              A modified file with a new hash can still be authored by anyone.
              Venue data is not signed or authenticated by this receipt.
            </p>
            <p>
              Live snapshots expire after 30 seconds. Historical replay remains
              historical. Your positions are stored only when you save;
              exporting reveals the inputs to whoever receives the file.
            </p>
            <a
              href="https://pacifica.gitbook.io/docs/api-documentation/api/rest-api/markets/get-orderbook"
              target="_blank"
              rel="noreferrer"
              className="text-button"
            >
              Pacifica public data documentation
              <Icon name="external" size={14} />
            </a>
          </div>
        </Modal>
      )}
      {modal === "assumptions" && (
        <Modal
          title="Make the assumptions yours."
          onClose={() => setModal(null)}
        >
          <div className="method-content">
            <p>
              These are scenario parameters, not verified account or venue
              requirements. Defaults are illustrative. Tiered margin and venue
              minimum orders are not modeled.
            </p>
            <div className="assumption-grid">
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
                value={input.feeBps}
                min={0}
                max={100}
                suffix="bps"
                onChange={(v) => numeric("feeBps", v)}
              />
              <Field
                id="maintenance"
                label="Maintenance ratio"
                value={input.maintenancePct}
                min={0.1}
                max={50}
                suffix="%"
                onChange={(v) => numeric("maintenancePct", v)}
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
            <p className="muted">
              Collateral means the initial USD allocation in this model. Review
              funding and realized adjustments yourself. Equity ratios are
              scenario outputs, not a claim that the venue considers an account
              safe.
            </p>
            <button className="button primary" onClick={() => setModal(null)}>
              Apply assumptions
            </button>
          </div>
        </Modal>
      )}
      {modal === "position" && (
        <Modal title="Read a public position." onClose={() => setModal(null)}>
          <div className="method-content">
            <p>
              Read supported SOL, BTC and ETH isolated positions on Pacifica by
              Solana public address. No connection or signature is needed. The
              address is sent to Pacifica’s public API.
            </p>
            <form onSubmit={importPositions}>
              <label className="field">
                <span>Solana public address</span>
                <input
                  className="address-input"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Enter a public wallet address"
                  required
                  autoComplete="off"
                  spellCheck="false"
                />
              </label>
              <button className="button primary" disabled={positionLoading}>
                {positionLoading
                  ? "Reading positions…"
                  : "Read public positions"}
              </button>
            </form>
            {notice?.error && (
              <p role="alert" className="inline-error">
                {notice.message}
              </p>
            )}
            {positions &&
              (positions.length ? (
                <div className="position-results">
                  {positions.map((p, i) => (
                    <button
                      className="position-result"
                      key={i}
                      onClick={() => choosePosition(p)}
                    >
                      <strong>
                        {p.symbol} · {p.side}
                      </strong>
                      <span>
                        {num(p.quantity)} units · {money(p.collateral)}{" "}
                        allocated
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="empty-inline">
                  <h3>No supported isolated positions.</h3>
                  <p>
                    Cross-margin accounts and other markets are excluded. Enter
                    a scenario manually to continue.
                  </p>
                </div>
              ))}
            <p className="muted">
              Import reads size, entry and allocated margin. It does not
              calculate live account equity or apply funding. Review the
              imported collateral before relying on a scenario.
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
