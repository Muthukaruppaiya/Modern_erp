import { toast } from "../../components/Feedback.jsx";

const BASE = "/api/v1";
let inFlight = 0;

function setBusy(delta) {
  inFlight = Math.max(0, inFlight + delta);
  window.dispatchEvent(new CustomEvent("api:busy", { detail: inFlight }));
}

/** Success message for a write request, from its URL. null = stay quiet. */
function successMessage(method, path) {
  if (path.startsWith("/auth/")) return null;
  const p = path.split("?")[0];
  const rules = [
    [/\/weighment\/[^/]+\/first$/, "First weight saved"],
    [/\/weighment\/[^/]+\/second$/, "Second weight saved — document created"],
    [/\/gate\/entries\/[^/]+\/out$/, "Gate out recorded"],
    [/\/gate\/entries\/[^/]+\/office$/, "Vehicle mapped and sent on"],
    [/\/gate\/entries\/[^/]+\/complete$/, "Quantities saved — document created"],
    [/\/gate\/entries\/[^/]+\/release$/, "Vehicle released for exit"],
    [/\/gate\/entries$/, "Gate entry recorded"],
    [/\/confirm$/, "Confirmed"],
    [/\/cancel$/, "Cancelled"],
    [/\/reverse$/, "Reversal entry posted"],
    [/\/finance\/sync$/, "Missing ledger entries posted"],
    [/\/finance\/bank-reconciliation\/lines\//, "Bank date updated"],
    [/\/finance\/expenses$/, "Expense posted"],
    [/\/finance\/journals$/, "Voucher posted"],
    [/\/payments$/, "Payment recorded"],
    [/\/complete$/, "Completed"],
    [/\/status$/, "Status updated"],
  ];
  for (const [re, msg] of rules) if (re.test(p)) return msg;
  if (method === "DELETE") return "Deleted";
  if (method === "PUT" || method === "PATCH") return "Changes saved";
  if (method === "POST") return "Saved";
  return null;
}

/**
 * fetch wrapper. Options:
 *   silent: true  → no automatic success/error notification (the caller handles it)
 */
export async function api(path, { method = "GET", body, companyId, silent = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  const cid = companyId || localStorage.getItem("erp_company_id");
  if (cid) headers["X-Company-Id"] = cid;
  const write = method !== "GET";
  setBusy(1);
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: "include",
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const message = "Cannot reach the server. Check that the API is running and your connection.";
    if (!silent) toast.error(message);
    throw new Error(message);
  } finally {
    setBusy(-1);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = json?.error?.message || "Request failed";
    // Reads show their errors inline; writes also get a pop-up so the message is never missed.
    if (write && !silent && !path.startsWith("/auth/")) toast.error(message);
    throw new Error(message);
  }
  if (write && !silent) {
    const msg = successMessage(method, path);
    if (msg) toast.success(msg);
  }
  return json;
}
