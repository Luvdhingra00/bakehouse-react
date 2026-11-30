import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { PageLoader } from "@/components/ui/States";

// Replaces Next.js middleware: guards routes on the client.
// The API re-checks the role on every request, so this is for UX, not security.
export default function ProtectedRoute({ role }) {
  const { user, loading } = useAuth();
  const { pathname, search } = useLocation();

  if (loading) return <PageLoader />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  if (role === "admin" && user.role !== "admin") return <Navigate to="/" replace />;
  return <Outlet />;
}
