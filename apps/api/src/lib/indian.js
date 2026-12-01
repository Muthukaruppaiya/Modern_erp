import { gstinProblem, isValidIfsc, isValidPan, isValidPincode, isValidTan, normalizeIndianPhone } from "@erp/shared";
import { AppError } from "./errors.js";

const bad = (msg) => { throw new AppError(400, "INVALID", msg); };
const up = (v) => (v == null ? v : String(v).trim().toUpperCase());

/**
 * Validates and normalises Indian identifiers on a party / company / branch body (mutates and returns it):
 *  - GSTIN: format + check digit; state code and PAN are taken from it (and must agree if also given)
 *  - PAN, TAN, IFSC, PIN code formats
 *  - phone → "+91 98400 12345" (mobile) or "044-25951111" (landline with STD code)
 */
export function normalizeIndianFields(body, { label = "", hasPan = true } = {}) {
  const p = label ? `${label}: ` : "";
  if (body.gstin !== undefined) {
    body.gstin = up(body.gstin) || null;
    if (body.gstin) {
      const problem = gstinProblem(body.gstin);
      if (problem) bad(p + problem);
      const st = body.gstin.slice(0, 2);
      // The GSTIN fixes the state (place of supply): it overrides whatever state was picked.
      body.stateCode = st;
      const panInGstin = body.gstin.slice(2, 12);
      if (body.pan && up(body.pan) !== panInGstin) bad(`${p}PAN ${up(body.pan)} does not match the PAN inside the GSTIN (${panInGstin})`);
      if (hasPan) body.pan = panInGstin;
    }
  }
  if (body.stateCode) {
    body.stateCode = String(body.stateCode).padStart(2, "0");
    if (!/^(0[1-9]|[12]\d|3[0-8]|97|99)$/.test(body.stateCode)) bad(`${p}Invalid GST state code ${body.stateCode}`);
  }
  if (body.pan !== undefined) {
    body.pan = up(body.pan) || null;
    if (body.pan && !isValidPan(body.pan)) bad(`${p}PAN must look like ABCDE1234F (5 letters, 4 digits, 1 letter; 4th letter = holder type)`);
  }
  if (body.tan !== undefined && body.tan) {
    body.tan = up(body.tan);
    if (!isValidTan(body.tan)) bad(`${p}TAN must look like CHEA12345B`);
  }
  if (body.ifsc !== undefined && body.ifsc) {
    body.ifsc = up(body.ifsc);
    if (!isValidIfsc(body.ifsc)) bad(`${p}IFSC must be 11 characters like HDFC0001234`);
  }
  if (body.pincode !== undefined) {
    body.pincode = body.pincode ? String(body.pincode).trim() : null;
    if (body.pincode && !isValidPincode(body.pincode)) bad(`${p}PIN code must be 6 digits (not starting with 0)`);
  }
  if (body.phone !== undefined) {
    if (body.phone && String(body.phone).trim()) {
      const n = normalizeIndianPhone(body.phone);
      if (!n) bad(`${p}Phone must be a 10-digit mobile (starting 6–9) or a landline with STD code, e.g. 044-25951111`);
      body.phone = n;
    } else body.phone = null;
  }
  if (body.email !== undefined) {
    body.email = body.email ? String(body.email).trim().toLowerCase() : null;
    if (body.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)) bad(`${p}Email ${body.email} is not valid`);
  }
  return body;
}
