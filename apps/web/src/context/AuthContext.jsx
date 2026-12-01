import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api } from "../services/api/client.js";
import { hideBootLoader } from "../components/Loading.jsx";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [companyId, setCompanyId] = useState(localStorage.getItem("erp_company_id"));
  const [loading, setLoading] = useState(true);

  async function refresh() {
    try {
      const { data } = await api("/auth/me");
      setUser(data);
      const first = data.companies?.[0]?.id;
      const current = localStorage.getItem("erp_company_id");
      const next = data.companies.some((c) => c.id === current) ? current : first;
      if (next) {
        localStorage.setItem("erp_company_id", next);
        setCompanyId(next);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
      hideBootLoader();
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  const company = user?.companies?.find((c) => c.id === companyId) || user?.companies?.[0];

  const value = useMemo(
    () => ({
      user,
      company,
      companyId: company?.id,
      loading,
      refresh,
      switchCompany: (id) => {
        localStorage.setItem("erp_company_id", id);
        setCompanyId(id);
      },
      has: (perm) => {
        if (company?.role === "Admin") return true;
        if (!perm) return true;
        if (Array.isArray(perm)) return perm.some((p) => company?.permissions?.includes(p));
        return company?.permissions?.includes(perm);
      },
    }),
    [user, company, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
