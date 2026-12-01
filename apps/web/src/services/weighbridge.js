/**
 * Reads a weight from a weighbridge indicator over a serial port (Web Serial API — Chrome / Edge).
 * Indicators stream readings continuously; we take the weight once STABLE_COUNT consecutive
 * readings agree (the truck has settled).
 */
const STABLE_COUNT = 4;

export const serialSupported = () => typeof navigator !== "undefined" && "serial" in navigator;

/** Extracts a weight (kg) from one line of indicator output. Returns null if none. */
export function parseWeight(line, pattern) {
  let text = String(line).replace(/[\x00-\x1f]/g, " ").trim();
  if (!text) return null;
  if (pattern) {
    const m = text.match(new RegExp(pattern, "i"));
    return m && m[1] !== undefined && Number.isFinite(Number(m[1])) ? Number(m[1]) : null;
  }
  // Some indicators send the digits reversed after "=" (e.g. "=05.4321" means 12345.0)
  if (/^=\d/.test(text)) text = text.slice(1).split("").reverse().join("");
  const nums = text.match(/[-+]?\d+(?:\.\d+)?/g);
  if (!nums) return null;
  const v = Number(nums[nums.length - 1]);
  return Number.isFinite(v) ? Math.abs(v) : null;
}

let cachedPort = null;

async function getPort() {
  if (cachedPort) return cachedPort;
  const granted = await navigator.serial.getPorts();
  cachedPort = granted[0] || await navigator.serial.requestPort();
  return cachedPort;
}

export function forgetPort() { cachedPort = null; }

/**
 * Opens the port, reads until the weight is stable, closes the port.
 * onReading(value, stableSoFar) is called for each live reading.
 */
export async function readStableWeight({ baudRate = 9600, pattern = "", timeoutMs = 15000, onReading, signal } = {}) {
  if (!serialSupported()) throw new Error("This browser cannot read serial ports. Use Chrome or Edge on the weighbridge PC.");
  const port = await getPort();
  try {
    await port.open({ baudRate: Number(baudRate) || 9600, dataBits: 8, stopBits: 1, parity: "none" });
  } catch (e) {
    if (!/already open/i.test(e.message)) { forgetPort(); throw new Error(`Could not open the scale port: ${e.message}`); }
  }
  const reader = port.readable.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let last = null;
  let same = 0;
  const deadline = Date.now() + timeoutMs;
  const timer = setTimeout(() => reader.cancel().catch(() => {}), timeoutMs);
  const abort = () => reader.cancel().catch(() => {});
  signal?.addEventListener("abort", abort);
  try {
    while (Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const parts = buf.split(/[\r\n\x02\x03]+/);
      buf = parts.pop() || "";
      for (const p of parts) {
        const w = parseWeight(p, pattern);
        if (w == null) continue;
        same = last !== null && Math.abs(w - last) < 0.0001 ? same + 1 : 1;
        last = w;
        onReading?.(w, same);
        if (same >= STABLE_COUNT) return w;
      }
      if (buf.length > 512) buf = buf.slice(-128);
    }
    if (signal?.aborted) throw new Error("Cancelled");
    throw new Error(last === null ? "No reading from the scale — check the cable, port and baud rate" : `Weight did not settle (last reading ${last} kg) — wait for the truck to stop and try again`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    try { reader.releaseLock(); } catch {}
    try { await port.close(); } catch {}
  }
}
