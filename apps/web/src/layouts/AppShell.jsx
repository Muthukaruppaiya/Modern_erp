import { useEffect, useMemo, useRef, useState } from "react";
import { TopProgress } from "../components/Loading.jsx";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../services/api/client.js";
import { NAV, activeLink, moduleFor } from "../nav.js";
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

function ModuleItem({ m, collapsed, active, onHover }) {
  return (
    <NavLink
      to={m.to}
      end={m.to === "/"}
      title={m.label}
      onMouseEnter={(e) => onHover(m, e.currentTarget)}
      onFocus={(e) => onHover(m, e.currentTarget)}
      className={`nav-item ${active ? "active" : ""} ${collapsed ? "justify-center" : ""}`}
    >
      <Icon name={m.icon} />
      {!collapsed && <span className="flex-1">{m.label}</span>}
      {!collapsed && m.groups && <span className="opacity-40 -rotate-90"><Icon name="chevron" size={14} /></span>}
    </NavLink>
  );
}

/** Panel beside the sidebar with a module's pages in short labelled columns. */
function Flyout({ m, top, left, pathname, onEnter, onLeave, onPick }) {
  const current = activeLink(m, pathname);
  const cols = Math.min(m.groups.length, m.groups.length > 3 ? 3 : m.groups.length);
  return (
    <div
      className="nav-flyout glass-card"
      style={{ top, left, "--cols": cols }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      role="menu"
      aria-label={`${m.label} pages`}
    >
      <div className="nav-flyout-head">
        <span className="nav-flyout-icon"><Icon name={m.icon} size={18} /></span>
        <Link to={m.to} onClick={onPick} className="font-bold text-[15px] text-[var(--card-ink)] no-underline">{m.label}</Link>
        <div className="ml-auto flex flex-wrap gap-1.5">
          {(m.actions || []).map((a) => (
            <Link key={a.to} to={a.to} onClick={onPick} className="nav-flyout-action">+ {a.label}</Link>
          ))}
        </div>
      </div>
      <div className="nav-flyout-grid">
        {m.groups.map((g) => (
          <div key={g.label}>
            <div className="nav-flyout-group">{g.label}</div>
            {g.items.map((i) => (
              <Link key={i.to} to={i.to} onClick={onPick} role="menuitem" className={`nav-flyout-link ${current?.to === i.to ? "active" : ""}`}>
                <span className="font-semibold">{i.label}</span>
                {i.desc && <span className="nav-flyout-desc">{i.desc}</span>}
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Compact bar at the top of module pages: groups as small drop-down menus. */
function ModuleBar({ m, pathname, gstin }) {
  const [openGroup, setOpenGroup] = useState(null);
  const current = activeLink(m, pathname);
  useEffect(() => setOpenGroup(null), [pathname]);
  useEffect(() => {
    if (!openGroup) return;
    const close = (e) => { if (!e.target.closest?.(".module-bar")) setOpenGroup(null); };
    const esc = (e) => e.key === "Escape" && setOpenGroup(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [openGroup]);
  return (
    <div className="module-bar">
      <Link to={m.to} className="module-bar-title"><Icon name={m.icon} size={16} /> {m.label}</Link>
      <div className="module-bar-groups">
        {m.groups.map((g) => {
          const isActive = g.items.some((i) => i.to === current?.to);
          if (g.items.length === 1) {
            const i = g.items[0];
            return <Link key={g.label} to={i.to} className={`module-tab ${isActive ? "active" : ""}`}>{i.label}</Link>;
          }
          return (
            <div key={g.label} className="relative">
              <button type="button" className={`module-tab ${isActive ? "active" : ""} ${openGroup === g.label ? "open" : ""}`}
                aria-expanded={openGroup === g.label} onClick={() => setOpenGroup(openGroup === g.label ? null : g.label)}>
                {g.label}{isActive && current ? <span className="module-tab-sub">· {current.label}</span> : null}
                <span className={`transition ${openGroup === g.label ? "rotate-180" : ""}`}><Icon name="chevron" size={13} /></span>
              </button>
              {openGroup === g.label && (
                <div className="module-menu glass-card" role="menu">
                  {g.items.map((i) => (
                    <Link key={i.to} to={i.to} role="menuitem" className={`nav-flyout-link ${current?.to === i.to ? "active" : ""}`}>
                      <span className="font-semibold">{i.label}</span>
                      {i.desc && <span className="nav-flyout-desc">{i.desc}</span>}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="module-bar-actions">
        {(m.actions || []).slice(0, 2).map((a) => <Link key={a.to} to={a.to} className="nav-flyout-action">+ {a.label}</Link>)}
        {gstin && <span className="crumb-chip hidden xl:inline-flex">GSTIN {gstin}</span>}
      </div>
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
  const [flyout, setFlyout] = useState(null);
  const flyoutTimer = useRef(null);
  const [hit, setHit] = useState(0);
  const [blob, setBlob] = useState(0);
  // Phones and small tablets: the sidebar becomes a slide-in drawer (no hover flyouts).
  const [isMobile, setIsMobile] = useState(() => window.matchMedia("(max-width: 820px)").matches);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 820px)");
    const on = () => { setIsMobile(mq.matches); setDrawer(false); };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // The sidebar stays expanded while its flyout is open, so the panel doesn't jump.
  const sideOpen = isMobile ? drawer : (hoverOpen || Boolean(flyout)) && boot === "ready";
  const collapsed = !sideOpen;
  const isHome = location.pathname === "/";
  const currentModule = useMemo(() => moduleFor(location.pathname), [location.pathname]);

  function showFlyout(m, el) {
    clearTimeout(flyoutTimer.current);
    if (isMobile) return;
    if (!m.groups) return setFlyout(null);
    const r = el.getBoundingClientRect();
    const top = Math.max(16, Math.min(r.top - 12, window.innerHeight - 420));
    setFlyout({ m, top });
  }
  function hideFlyoutSoon() {
    clearTimeout(flyoutTimer.current);
    flyoutTimer.current = setTimeout(() => setFlyout(null), 180);
  }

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
    setFlyout(null);
    setQuery("");
    setDrawer(false);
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
      <TopProgress />
      <div className={`liquid-bg ${isHome ? "is-home" : ""}`} aria-hidden>
        <div className="orb orb-a" /><div className="orb orb-b" /><div className="orb orb-c" />
        <div className="home-scene" />
        <div className="cursor-spot" />
      </div>
      <div className={`splash-logo ${boot === "splash" ? "" : "to-side"} ${boot === "ready" ? "gone" : ""}`}>N</div>
      <div className={`app-frame boot-${boot} ${isHome ? "is-home" : ""}`}>
      <div className="app-shell" style={{ "--side": sideOpen ? "240px" : "76px" }}>
        {isMobile && drawer && <div className="mobile-scrim" onClick={() => setDrawer(false)} aria-hidden />}
        <aside
          className={`side ${sideOpen ? "is-open" : ""}`}
          onMouseEnter={() => !isMobile && boot === "ready" && setHoverOpen(true)}
          onMouseLeave={() => { setHoverOpen(false); hideFlyoutSoon(); }}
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
                {sec.items.map((m) => (
                  <ModuleItem key={m.id} m={m} collapsed={collapsed} active={m.to === "/" ? location.pathname === "/" : currentModule?.id === m.id} onHover={showFlyout} />
                ))}
              </div>
            ))}
          </nav>
        </aside>
        <div className="workspace">
          <header className="mx-4 mt-4">
            <div className="topbar">
            <button type="button" className="icon-btn menu-btn" aria-label="Open menu" onClick={() => setDrawer(true)}><Icon name="menu" size={20} /></button>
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
              <button type="button" className="pill !m-0 !px-3 hide-sm" onClick={() => navigate("/account")} title="My account & password"><Icon name="shield" /></button>
              <button className="pill !m-0 !px-3" onClick={logout} title="Sign out"><Icon name="logout" /></button>
            </div>
            </div>
          </header>
          <main className="p-5 md:px-7 md:pb-8">
            {currentModule ? (
              <ModuleBar m={currentModule} pathname={location.pathname} gstin={company?.gstin} />
            ) : (
              <div className="crumb">
                {crumb.split(" / ").map((part) => <span key={part} className="crumb-chip">{part}</span>)}
                <span className="crumb-chip">GSTIN {company?.gstin || "—"}</span>
              </div>
            )}
            <div className="page-flow" key={location.pathname + (company?.id || "")}>
              <Outlet />
            </div>
          </main>
        </div>
      </div>
      </div>
      {flyout && boot === "ready" && (
        <Flyout
          m={flyout.m}
          top={flyout.top}
          left={262}
          pathname={location.pathname}
          onEnter={() => clearTimeout(flyoutTimer.current)}
          onLeave={hideFlyoutSoon}
          onPick={() => { setFlyout(null); setHoverOpen(false); }}
        />
      )}
    </>
  );
}
