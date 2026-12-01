import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export default function Protected() {
  const { user, loading } = useAuth();
  // While the session is checked, the boot loading screen from index.html stays on top.
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}
