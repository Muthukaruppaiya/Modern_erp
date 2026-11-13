const BASE = "/api/v1";

export async function api(path, { method = "GET", body, companyId } = {}) {
  const headers = { "Content-Type": "application/json" };
  const cid = companyId || localStorage.getItem("erp_company_id");
  if (cid) headers["X-Company-Id"] = cid;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    credentials: "include",
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = json?.error?.message || "Request failed";
    throw new Error(message);
  }
  return json;
}
