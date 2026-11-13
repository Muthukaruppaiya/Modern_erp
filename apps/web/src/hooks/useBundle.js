import { useEffect, useState } from "react";
import { api } from "../services/api/client.js";

const empty = { lists: {}, uoms: [], taxes: [], cats: [], warehouses: [], roles: [], branches: [], products: [], suppliers: [], customers: [] };

export function useBundle() {
  const [bundle, setBundle] = useState(empty);
  const [error, setError] = useState("");
  useEffect(() => {
    api("/lookups/bundle")
      .then((r) => setBundle({ ...empty, ...r.data }))
      .catch((e) => setError(e.message));
  }, []);
  return { bundle, error };
}
