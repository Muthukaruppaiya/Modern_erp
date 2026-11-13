import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export default function Protected() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <>
        <div className="liquid-bg" aria-hidden><div className="orb orb-a" /><div className="orb orb-b" /></div>
        <div className="relative z-10 p-10 page-sub">Loading workspace…</div>
      </>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}
