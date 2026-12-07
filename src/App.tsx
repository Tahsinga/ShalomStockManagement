import { Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import Layout from '@/components/Layout';
import { ALL_PATHS } from '@/components/nav';
import Login from '@/pages/Login';
import Dashboard from '@/pages/Dashboard';
import GoodsReceived from '@/pages/GoodsReceived';
import { ProductList, Categories } from '@/pages/Products';
import { ForgotPassword, ResetPassword } from '@/pages/PasswordReset';
import Profile from '@/pages/Profile';
import Placeholder from '@/pages/Placeholder';

const BUILT: Record<string, ReactNode> = {
  '/dashboard': <Dashboard />,
  '/inventory/grn': <GoodsReceived />,
  '/products/list': <ProductList />,
  '/products/categories': <Categories />,
  '/profile': <Profile />,
};

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading)
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        {ALL_PATHS.map((p) => (
          <Route key={p} path={p} element={BUILT[p] ?? <Placeholder />} />
        ))}
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
