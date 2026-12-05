import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CAPACITY_SAMPLE_MS,
  CAPACITY_SOCKET,
  capacityHistoryKey,
  computeExitCapacity,
  createCapacityReport,
  getCapacityAlert,
  loadCapacityHistory,
  parseBookStream,
  parsePhoenixBookStream,
  PHOENIX_CAPACITY_SOCKET,
} from "./capacity.js";
import "./capacity.css";

const MAX_HISTORY = 360;
const amount = (value) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(value);
const time = (value) => new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const compact = (value) => (Math.abs(value) >= 1000 ? `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value / 1000)}k` : new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value));

function MetricValue({ value, unit, warning = false }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = ref.current.animate(
      [{ transform: "translateY(3px)", opacity: 0.68 }, { transform: "translateY(0)", opacity: 1 }],
      { duration: 170, easing: "cubic-bezier(.2,.7,.3,1)" },
    );
    return () => animation.cancel();
  }, [value]);
  return <strong ref={ref} className={warning ? "is-warning" : ""}>{amount(value)} <small>{unit}</small></strong>;
}

function streamBook(raw) {
  return {
    symbol: raw.symbol,
    timestamp: raw.timestamp,
    bids: raw.bids,
    asks: raw.asks,
  };
}

function CapacityChart({ samples, current, requested, now }) {
  const width = 620, height = 118, left = 64, right = width - 8, top = 10, bottom = height - 24;
  const all = [...samples.map((sample) => sample.capacity.capacity), current.capacity];
  const max = Math.max(requested, ...all, 1) * 1.12;
  const firstAt = samples[0]?.at ?? now;
  const span = Math.min(30 * 60 * 1000, Math.max(60_000, now - firstAt));
  const startAt = now - span;
  const points = samples.map((sample) => {
    const x = left + Math.max(0, Math.min(1, (sample.at - startAt) / span)) * (right - left);
    const y = bottom - sample.capacity.capacity / max * (bottom - top);
    return `${x},${y}`;
  });
  const liveY = bottom - Math.min(requested, max) / max * (bottom - top);
  return (
    <svg className="capacity-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Pacifica live visible exit capacity history: ${amount(current.capacity)} units, against ${amount(requested)} requested.`}>
      {[0, 0.5, 1].map((tick) => {
        const y = bottom - tick * (bottom - top);
        return <g key={tick}><line x1={left} x2={right} y1={y} y2={y} className="capacity-grid" /><text x={left - 8} y={y + 3} textAnchor="end" className="capacity-axis">{compact(max * tick)}</text></g>;
      })}
      <line x1={left} x2={right} y1={liveY} y2={liveY} className="capacity-request" />
      {points.length >= 3 && <polyline points={points.join(" ")} className="capacity-history-line" />}
      {points.length > 0 && <circle cx={points.at(-1).split(",")[0]} cy={points.at(-1).split(",")[1]} r="3.5" className="capacity-history-dot" />}
      {samples.length > 1 && samples.length < 3 && points.map((p, i) => <circle key={i} cx={p.split(",")[0]} cy={p.split(",")[1]} r="2.5" className="capacity-history-dot" />)}
      {samples.length < 3 && <text x={(left + right) / 2} y={(top + bottom) / 2} textAnchor="middle" className="capacity-axis capacity-collecting">{samples.length ? `COLLECTING SAMPLES · ${samples.length}/3` : "WATCH LIVE TO START A LOCAL HISTORY"}</text>}
      <text x={left} y={height - 4} textAnchor="start" className="capacity-axis">{samples.length ? time(firstAt) : "WAITING FOR SAMPLES"}</text>
      <text x={right} y={height - 4} textAnchor="end" className="capacity-axis">{samples.length ? `NOW · ${Math.max(1, Math.round(span / 60_000))} MIN VIEW` : "30 MIN LOCAL HISTORY"}</text>
    </svg>
  );
}

export function CapacityMonitor({ book, input, breakPrice = null }) {
  const [active, setActive] = useState(false);
  const [connection, setConnection] = useState("idle");
  const [liveBook, setLiveBook] = useState(() => streamBook(book));
  const [samples, setSamples] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [notice, setNotice] = useState("");
  const [lastDipAt, setLastDipAt] = useState(null);
  const notifySupported = typeof window !== "undefined" && "Notification" in window;
  const [notifyOn, setNotifyOn] = useState(false);
  const lastNotifiedRef = useRef(0);
  const latestRef = useRef(streamBook(book));
  const inputRef = useRef(input);
  const hasStreamBookRef = useRef(false);
  inputRef.current = input;
  const isPhoenix = book.source === "phoenix";
  const historyKey = capacityHistoryKey(input.symbol, input.side, input.slippageBps, book.source);
  const requested = input.quantity * input.closePct / 100;

  useEffect(() => {
    const stored = loadCapacityHistory(historyKey);
    setSamples(stored);
    setLiveBook(streamBook(book));
    latestRef.current = streamBook(book);
  }, [historyKey, book]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try { localStorage.setItem(historyKey, JSON.stringify(samples.slice(-MAX_HISTORY))); } catch { setNotice("Local storage is full. Export your capacity history and clear old browser data."); }
  }, [historyKey, samples]);

  useEffect(() => {
    if (!active) {
      setConnection("idle");
      return;
    }
    hasStreamBookRef.current = false;
    let socket, reconnectTimer, heartbeat, stopped = false, attempt = 0;
    const sampler = window.setInterval(() => {
      const latest = latestRef.current;
      const at = Date.now();
      if (!hasStreamBookRef.current || at - latest.timestamp > 30_000) return;
      const activeInput = inputRef.current;
      const snapshot = { ...latest, bids: latest.bids.map((x) => ({ ...x })), asks: latest.asks.map((x) => ({ ...x })) };
      const inputSnapshot = { symbol: activeInput.symbol, side: activeInput.side, quantity: activeInput.quantity, closePct: activeInput.closePct, slippageBps: activeInput.slippageBps };
      const capacity = computeExitCapacity(snapshot, inputSnapshot.side, inputSnapshot.slippageBps, inputSnapshot.quantity * inputSnapshot.closePct / 100);
      setSamples((existing) => [...existing, { at, book: snapshot, input: inputSnapshot, capacity }].filter((sample) => at - sample.at <= 30 * 60 * 1000).slice(-MAX_HISTORY));
    }, CAPACITY_SAMPLE_MS);
    const connect = () => {
      if (stopped) return;
      setConnection(attempt ? "reconnecting" : "connecting");
      socket = new WebSocket(isPhoenix ? PHOENIX_CAPACITY_SOCKET : CAPACITY_SOCKET);
      socket.addEventListener("open", () => {
        attempt = 0;
        setConnection("live");
        socket.send(JSON.stringify(isPhoenix
          ? { type: "subscribe", subscription: { channel: "l2Book", coin: input.symbol } }
          : { method: "subscribe", params: { source: "book", symbol: input.symbol, agg_level: 1 } }));
        heartbeat = window.setInterval(() => {
          if (!isPhoenix && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ method: "ping" }));
        }, 25000);
      });
      socket.addEventListener("message", (event) => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (isPhoenix ? message?.channel !== "l2Book" || message.coin !== input.symbol : message?.channel !== "book" || message.data?.s !== input.symbol) return;
        try {
          const parsed = isPhoenix ? parsePhoenixBookStream(message, input.symbol) : parseBookStream(message, input.symbol);
          latestRef.current = parsed;
          hasStreamBookRef.current = true;
          setLiveBook(parsed);
        } catch (error) {
          setNotice(error.message);
        }
      });
      socket.addEventListener("error", () => setConnection("reconnecting"));
      socket.addEventListener("close", () => {
        window.clearInterval(heartbeat);
        if (stopped) return;
        attempt += 1;
        setConnection("reconnecting");
        reconnectTimer = window.setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(attempt - 1, 4)));
      });
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      window.clearInterval(heartbeat);
      window.clearInterval(sampler);
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    };
  }, [active, input.symbol, isPhoenix]);

  const current = useMemo(() => computeExitCapacity(liveBook, input.side, input.slippageBps, requested), [liveBook, input.side, input.slippageBps, requested]);
  const uncovered = current.capacity + 1e-9 < requested;
  const fresh = now - liveBook.timestamp <= 30000;
  const previousCapacity = samples.length > 0 ? samples[0].capacity.capacity : current.capacity;
  const changePct = previousCapacity > 0 ? ((current.capacity - previousCapacity) / previousCapacity) * 100 : 0;
  const alertKind = getCapacityAlert({ active, fresh, capacity: current.capacity, requested, samples, now });
  const dippedNow = active && fresh && current.capacity + 1e-9 < requested;
  useEffect(() => {
    if (dippedNow) setLastDipAt(Date.now());
  }, [dippedNow, current.capacity]);
  useEffect(() => {
    if (!active) setLastDipAt(null);
  }, [active]);
  const recentDipSeconds = !dippedNow && active && lastDipAt && now - lastDipAt < 10_000 ? Math.max(1, Math.round((now - lastDipAt) / 1000)) : null;
  // Distance from the live midpoint to the breaking-point price for this position.
  const breakDistancePct =
    breakPrice > 0 && current.mid > 0
      ? ((input.side === "long" ? current.mid - breakPrice : breakPrice - current.mid) / current.mid) * 100
      : null;
  const breakAlert =
    active && fresh && breakDistancePct !== null
      ? breakDistancePct <= 0
        ? "Live price has reached your breaking point. The model margin no longer holds."
        : breakDistancePct < 2
          ? `Live price is ${breakDistancePct.toFixed(1)}% from your breaking point.`
          : ""
      : "";
  const alertMessage = breakAlert || ({
    stale: "The book stream is stale. Live alerts are paused until fresh levels arrive.",
    "below-plan": "Visible capacity is below the planned close size.",
    deterioration: "Visible capacity has fallen 20% or more versus approximately 30 seconds ago.",
    "snapshot-below-plan": "This snapshot's visible capacity is below the planned close size.",
  }[alertKind] ?? (recentDipSeconds ? `Visible capacity dipped below the planned close ${recentDipSeconds}s ago. The book is moving fast at this limit.` : ""));

  useEffect(() => {
    if (!notifyOn || !active || !alertMessage || !notifySupported) return;
    if (Notification.permission !== "granted" || !document.hidden) return;
    if (Date.now() - lastNotifiedRef.current < 30_000) return;
    lastNotifiedRef.current = Date.now();
    try {
      new Notification(`Exitweft · ${input.symbol} exit capacity`, { body: alertMessage, tag: "exitweft-capacity" });
    } catch {
      /* some browsers only allow notifications from a service worker */
    }
  }, [alertMessage, notifyOn, active, notifySupported, input.symbol]);

  async function toggleNotify() {
    if (notifyOn) return setNotifyOn(false);
    if (!notifySupported) return;
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission === "granted") setNotifyOn(true);
    else setNotice("Browser notifications are blocked for this site. Allow them in your browser settings to get alerts in the background.");
  }

  async function exportReport() {
    try {
      const report = await createCapacityReport({ input, venue: book.venue, samples });
      const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `exitweft-capacity-${input.symbol.toLowerCase()}-${report.sha256.slice(0, 10)}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Capacity history exported with captured books and a SHA-256 integrity digest.");
    } catch (error) { setNotice(error.message); }
  }

  return (
    <section className="capacity-monitor" aria-labelledby="capacity-title">
      <div className="capacity-head">
        <div>
          <span className="capacity-kicker">LIVE BOOK · LOCAL HISTORY</span>
          <h3 id="capacity-title">Exit guard: capacity and breaking point, live</h3>
          <p>Observed {isPhoenix ? "Phoenix onchain book" : "Pacifica"} levels inside your {input.slippageBps} bps limit. This is a book measure, not a fill promise.</p>
        </div>
        <div className="capacity-actions">
        <button className={`capacity-toggle ${active ? "is-active" : ""}`} disabled={!active && (book.source === "synthetic" || !fresh)} onClick={() => { setNotice(""); setActive((value) => !value); }}>
          <span className="capacity-led" />{active ? "Stop watch" : "Watch live"}
        </button>
        {notifySupported && book.source !== "synthetic" && (
          <button className={`capacity-notify ${notifyOn ? "is-on" : ""}`} aria-pressed={notifyOn} onClick={toggleNotify}>
            {notifyOn ? "Notifications on" : "Notify me"}
          </button>
        )}
        </div>
      </div>
      {book.source === "synthetic" ? (
        <div className="capacity-empty"><strong>Live venue snapshot needed</strong><span>Load a current venue book to watch actual levels. The rehearsal below remains available on the labeled fixture.</span></div>
      ) : (
        <>
          <div className="capacity-readout">
            <div className="capacity-total"><span>Visible exit capacity</span><MetricValue value={current.capacity} unit={input.symbol} /><span className="capacity-delta">{changePct > 0 ? "+" : ""}{changePct.toFixed(1)}% since first sample</span></div>
            <div className="capacity-coverage"><span>Against planned close</span><strong className={uncovered ? "is-warning" : ""}>{current.coveragePct.toFixed(0)}<small>%</small></strong><span>{amount(current.capacity)} / {amount(requested)} {input.symbol}</span></div>
            <div className="capacity-state"><span>{isPhoenix ? "Phoenix" : "Pacifica"} WebSocket</span><strong className={`state-${connection}`}>{connection === "live" && fresh ? "● LIVE" : connection === "connecting" ? "◌ CONNECTING" : connection === "reconnecting" ? "◌ RECONNECTING" : !fresh && active ? "! STALE" : "○ PAUSED"}</strong><span>{fresh ? `Book ${Math.max(0, Math.floor((now - liveBook.timestamp) / 1000))}s old` : "Last book is stale"} · {samples.length} samples / 30 min</span></div>
          </div>
          {breakDistancePct !== null && (
            <p className="capacity-break">
              Breaking point <strong>{breakPrice < 1 ? breakPrice.toPrecision(4) : breakPrice.toFixed(2)}</strong>
              {" · "}
              <span className={breakDistancePct < 2 ? "is-warning" : ""}>
                {breakDistancePct <= 0 ? "reached" : `${breakDistancePct.toFixed(1)}% from the live midpoint`}
              </span>
            </p>
          )}
          {(alertMessage || !!notice) && <div className={`capacity-alert ${notice ? "notice" : ""}`} role="status"><span>{notice || alertMessage}</span><strong>{notice ? "REPORT" : active && fresh ? "EXIT CAPACITY ALERT" : "SNAPSHOT CHECK"}</strong></div>}
          <CapacityChart samples={samples} current={current} requested={requested} now={now} />
          <div className="capacity-foot"><span>{samples.length ? `From ${time(samples[0].at)} to ${time(samples.at(-1).at)}` : "History starts when you watch the live book"} · saved on this device only</span><button className="capacity-export" disabled={!samples.length} onClick={exportReport}>Export reproducible history</button></div>
          <details className="capacity-data"><summary>Inspect captured samples</summary><div className="capacity-table-wrap"><table><thead><tr><th>Time</th><th>Midpoint</th><th>Visible capacity</th><th>Planned close</th></tr></thead><tbody>{samples.slice(-8).reverse().map((sample) => <tr key={`${sample.at}-${sample.book.timestamp}`}><td>{time(sample.at)}</td><td>{sample.capacity.mid.toPrecision(7)}</td><td>{amount(sample.capacity.capacity)} {sample.input.symbol}</td><td>{amount(sample.capacity.requested)} {sample.input.symbol}</td></tr>)}</tbody></table></div></details>
        </>
      )}
    </section>
  );
}

export { parseBookStream } from "./capacity.js";
