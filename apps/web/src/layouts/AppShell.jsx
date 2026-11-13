import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../services/api/client.js";
import { NAV } from "../nav.js";
import { Icon } from "../components/Icons.jsx";

function flattenNav() {
  const out = [{ label: "Overview", to: "/", group: "Main" }];
  NAV.forEach((sec) => {
    sec.items.forEach((g) => {
      if (g.to) out.push({ label: g.label, to: g.to, group: sec.section });
      (g.children || []).forEach((c) => out.push({ label: c.label, to: c.to, group: g.label }));
    });
  });
  return out;
}

const ALL_PAGES = flattenNav();

function NavGroup({ g, collapsed, open, setOpen, location }) {
  const hasKids = g.children?.length;
  const expanded = open[g.id];
  const childActive = g.children?.some((c) => location.pathname.startsWith(c.to));
  if (g.to) {
    return (
      <NavLink to={g.to} end title={g.label} className={({ isActive }) => `nav-item ${isActive ? "active" : ""} ${collapsed ? "justify-center" : ""}`}>
        <Icon name={g.icon} />
        {!collapsed && <span>{g.label}</span>}
      </NavLink>
    );
  }
  return (
    <div>
      <button
        type="button"
        title={g.label}
        className={`nav-item ${collapsed ? "justify-center" : ""} ${childActive ? "active" : ""}`}
        onClick={() => {
          if (collapsed) return;
          setOpen((o) => ({ ...o, [g.id]: !o[g.id] }));
        }}
      >
        <Icon name={g.icon} />
        {!collapsed && <span className="flex-1">{g.label}</span>}
        {!collapsed && hasKids && (
          <span className={`transition ${expanded ? "rotate-180" : ""}`}><Icon name="chevron" size={16} /></span>
        )}
      </button>
      {!collapsed && hasKids && (
        <div className={`nav-kids ${expanded ? "open" : ""}`}>
          <div>
            {g.children.map((c) => (
              <NavLink key={c.to} to={c.to} className={({ isActive }) => `nav-item nav-child ${isActive ? "active" : ""}`}>
                {c.label}
              </NavLink>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function AppShell() {
  const { user, company, switchCompany, has } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [hoverOpen, setHoverOpen] = useState(false);
  const [boot, setBoot] = useState("splash");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState({});
  const [hit, setHit] = useState(0);
  const [blob, setBlob] = useState(0);
  const collapsed = !hoverOpen;

  useEffect(() => {
    const dock = setTimeout(() => setBoot("dock"), 700);
    const ready = setTimeout(() => setBoot("ready"), 1550);
    return () => { clearTimeout(dock); clearTimeout(ready); };
  }, []);

  useEffect(() => {
    const onMove = (e) => {
      document.documentElement.style.setProperty("--px", `${e.clientX}px`);
      document.documentElement.style.setProperty("--py", `${e.clientY}px`);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  useEffect(() => {
    const next = {};
    NAV.forEach((sec) => {
      sec.items.forEach((g) => {
        if (g.children?.some((c) => location.pathname.startsWith(c.to))) next[g.id] = true;
      });
    });
    setOpen((prev) => ({ ...prev, ...next }));
    setQuery("");
  }, [location.pathname]);

  const sections = useMemo(
    () => NAV.map((sec) => ({
      ...sec,
      items: sec.items.filter((g) => has(g.perm)),
    })).filter((s) => s.items.length),
    [has, user, company]
  );

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 1) return [];
    return ALL_PAGES.filter((p) => p.label.toLowerCase().includes(q) || p.group.toLowerCase().includes(q)).slice(0, 8);
  }, [query]);

  const crumb = useMemo(() => {
    const page = ALL_PAGES.find((p) => p.to === location.pathname) || ALL_PAGES.find((p) => p.to !== "/" && location.pathname.startsWith(p.to));
    if (!page) return "Overview";
    return page.group === "Main" ? page.label : `${page.group} / ${page.label}`;
  }, [location.pathname]);

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    localStorage.removeItem("erp_company_id");
    navigate("/login");
  }

  function goResult(i = hit) {
    const item = results[i];
    if (!item) return;
    navigate(item.to);
    setQuery("");
  }

  return (
    <>
      <div className="liquid-bg" aria-hidden>
        <div className="orb orb-a" /><div className="orb orb-b" /><div className="orb orb-c" />
        <div className="cursor-spot" />
      </div>
      <div className={`splash-logo ${boot === "splash" ? "" : "to-side"} ${boot === "ready" ? "gone" : ""}`}>N</div>
      <div className={`app-frame boot-${boot}`}>
      <div className="app-shell" style={{ "--side": hoverOpen && boot === "ready" ? "240px" : "76px" }}>
        <aside
          className={`side ${hoverOpen && boot === "ready" ? "is-open" : ""}`}
          onMouseEnter={() => boot === "ready" && setHoverOpen(true)}
          onMouseLeave={() => setHoverOpen(false)}
        >
          <div className={`side-brand flex items-center gap-3 px-4 py-5 ${collapsed ? "justify-center" : ""}`}>
            <div className="brand-mark h-10 w-10 rounded-2xl bg-gradient-to-br from-sky-300/90 to-blue-500/80 text-white grid place-items-center font-extrabold">N</div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="font-semibold truncate tracking-tight text-slate-800">Nexus ERP</div>
                <div className="text-[11px] text-slate-500 truncate">{company?.tradeName || company?.legalName}</div>
              </div>
            )}
          </div>
          <nav
            className="relative flex-1 overflow-y-auto pb-3"
            onMouseMove={(e) => {
              const n = e.currentTarget.getBoundingClientRect();
              setBlob(e.clientY - n.top + e.currentTarget.scrollTop - 20);
            }}
          >
            <div className="liquid-indicator" style={{ transform: `translateY(${blob}px)` }} />
            {sections.map((sec) => (
              <div key={sec.section}>
                {!collapsed && <div className="nav-section">{sec.section}</div>}
                {sec.items.map((g) => (
                  <NavGroup key={g.id} g={g} collapsed={collapsed} open={open} setOpen={setOpen} location={location} />
                ))}
              </div>
            ))}
          </nav>
        </aside>
        <div className="workspace">
          <header className="mx-4 mt-4">
            <div className="topbar">
            <div className="header-search">
              <Icon name="search" size={16} />
              <input
                placeholder="Jump to any page…"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setHit(0); }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setHit((h) => Math.min(results.length - 1, h + 1)); }
                  if (e.key === "ArrowUp") { e.preventDefault(); setHit((h) => Math.max(0, h - 1)); }
                  if (e.key === "Enter") { e.preventDefault(); goResult(); }
                  if (e.key === "Escape") setQuery("");
                }}
              />
              <span className="kbd">⌘K</span>
              {results.length > 0 && (
                <div className="search-panel glass-card">
                  {results.map((r, i) => (
                    <button
                      type="button"
                      key={r.to}
                      className={`search-hit w-full text-left ${i === hit ? "active" : ""}`}
                      onMouseEnter={() => setHit(i)}
                      onClick={() => goResult(i)}
                    >
                      <span className="font-semibold">{r.label}</span>
                      <span className="text-[11px] text-[var(--card-muted)] ml-2">{r.group}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="ml-auto flex items-center gap-2">
              {user?.companies?.length > 1 && (
                <select className="w-auto" value={company?.id} onChange={(e) => switchCompany(e.target.value)}>
                  {user.companies.map((c) => <option key={c.id} value={c.id}>{c.legalName}</option>)}
                </select>
              )}
              <button type="button" className="icon-btn" title="Alerts">
                <Icon name="bell" size={18} />
              </button>
              <div className="avatar-ring h-10 w-10 rounded-full bg-gradient-to-br from-sky-400 to-blue-800 text-white grid place-items-center font-semibold">{user?.name?.[0] || "U"}</div>
              <div className="hidden md:block pr-1">
                <div className="text-sm font-semibold leading-tight text-[#0f2744]">{user?.name}</div>
                <div className="text-[11px] text-[#5b7390]">{company?.role}</div>
              </div>
              <button className="pill !m-0 !px-3" onClick={logout} title="Sign out"><Icon name="logout" /></button>
            </div>
            </div>
          </header>
          <main className="p-5 md:px-7 md:pb-8">
            <div className="crumb">
              {crumb.split(" / ").map((part) => <span key={part} className="crumb-chip">{part}</span>)}
              <span className="crumb-chip">GSTIN {company?.gstin || "—"}</span>
            </div>
            <div className="page-flow" key={location.pathname + (company?.id || "")}>
              <Outlet />
            </div>
          </main>
        </div>
      </div>
      </div>
    </>
  );
}
