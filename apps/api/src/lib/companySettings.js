/** Company-level preferences stored in companies.settings (JSON), merged over defaults. */
export const DEFAULT_SETTINGS = {
  print: {
    logo: "",            // data URL (PNG/JPEG/SVG), kept small
    bankName: "",
    bankAccount: "",
    bankIfsc: "",
    bankBranch: "",
    upiId: "",
    signatory: "Authorised Signatory",
    terms: "1. Goods once sold will not be taken back.\n2. Interest @18% p.a. will be charged on overdue bills.\n3. Subject to local jurisdiction.",
    footer: "This is a computer generated document.",
    accent: "#0f2744",
  },
  approval: {
    poLimit: 0,          // POs above this amount need approval (0 = off)
    // Purchase-request approval levels. A level applies when the PR's estimated value ≥ minAmount.
    prLevels: [
      { level: 1, name: "Department head", minAmount: 0 },
      { level: 2, name: "Purchase manager", minAmount: 0 },
      { level: 3, name: "Director / MD", minAmount: 100000 },
    ],
  },
  inventory: {
    valuation: "FIFO",   // FIFO | AVERAGE (weighted average)
    expiryWarnDays: 30,  // batches expiring within this many days are flagged
  },
  weighbridge: {
    baudRate: 9600,
    pattern: "",         // optional regex with one capture group for the weight
  },
};

export function companySettings(company) {
  const s = company?.settings && typeof company.settings === "object" ? company.settings : {};
  const out = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) out[k] = { ...v, ...(s[k] || {}) };
  return out;
}
