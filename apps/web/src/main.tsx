import { StrictMode, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import type { PermissionKey } from '@tailor/rules';
import '@tailor/ui/theme.css';
import './app/app.css';
import './i18n';
import { AppShell } from './app/AppShell';
import { can, useMe } from './app/me';
import { SHOP_MENU } from './app/menu';
import { CallbackPage } from './auth/CallbackPage';
import { SignInPage } from './auth/SignInPage';
import { startSignIn } from './auth/session';
import { AccountPage } from './pages/AccountPage';
import { WagesPage } from './pages/WagesPage';
import { AuditPage } from './pages/AuditPage';
import { BranchesPage } from './pages/BranchesPage';
import { ComingLaterPage } from './pages/ComingLaterPage';
import { HomePage } from './pages/HomePage';
import { NotAllowedPage } from './pages/NotAllowedPage';
import { PlatformShopsPage } from './pages/PlatformShopsPage';
import { RolesPage } from './pages/RolesPage';
import { CustomerPage } from './pages/CustomerPage';
import { CustomersPage } from './pages/CustomersPage';
import { FieldsPage } from './pages/FieldsPage';
import { FormBuilderPage } from './pages/FormBuilderPage';
import { FormsPage } from './pages/FormsPage';
import { OrderEditorPage } from './pages/OrderEditorPage';
import { OrderPage } from './pages/OrderPage';
import { OrdersPage } from './pages/OrdersPage';
import { PrintPage } from './pages/PrintPage';
import { RevisePage } from './pages/RevisePage';
import { MessageSettingsPage } from './pages/messages/MessageSettingsPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { ScanPage } from './pages/ScanPage';
import { MessagesPage } from './pages/messages/MessagesPage';
import { DashboardPage } from './pages/reports/DashboardPage';
import { ReportPage } from './pages/reports/ReportPage';
import { StagesPage } from './pages/StagesPage';
import { DeliveryPage } from './pages/work/DeliveryPage';
import { WorkPage } from './pages/work/WorkPage';
import { ShopSettingsPage } from './pages/ShopSettingsPage';
import { UsersPage } from './pages/UsersPage';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

/** Loads the user. If there is no valid sign-in, starts one. */
function SignedIn({ children }: { children: ReactNode }) {
  const me = useMe();

  useEffect(() => {
    const onSignedOut = () => void startSignIn(window.location.pathname);
    window.addEventListener('tailor:signed-out', onSignedOut);
    return () => window.removeEventListener('tailor:signed-out', onSignedOut);
  }, []);

  useEffect(() => {
    if (me.isError) void startSignIn(window.location.pathname);
  }, [me.isError]);

  if (!me.data) return null;
  return <>{children}</>;
}

/** Shows the page only to users holding one of the permissions. The API checks again. */
function Allow({
  permissions,
  platform,
  children,
}: {
  permissions?: PermissionKey[];
  platform?: boolean;
  children: ReactNode;
}) {
  const { data: me } = useMe();
  if (!me) return null;
  if (platform !== undefined && platform !== (me.kind === 'platform')) return <NotAllowedPage />;
  if (permissions && permissions.length > 0 && !can(me, ...permissions)) return <NotAllowedPage />;
  return <>{children}</>;
}

function Landing() {
  const { data: me } = useMe();
  if (!me) return null;
  return me.kind === 'platform' ? <HomePage /> : <Navigate to="/dashboard" replace />;
}

function ShopDashboard() {
  const { data: me } = useMe();
  if (!me) return null;
  return can(me, 'dashboard.view') ? <DashboardPage /> : <HomePage />;
}

function App() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignInPage />} />
      <Route path="/auth/callback" element={<CallbackPage />} />
      {/* Receipts print without the app's menu and top bar. */}
      <Route
        path="/orders/:id/print/:kind"
        element={
          <SignedIn>
            <Allow permissions={['orders.view', 'work.view_all']}>
              <PrintPage />
            </Allow>
          </SignedIn>
        }
      />
      <Route
        element={
          <SignedIn>
            <AppShell />
          </SignedIn>
        }
      >
        <Route index element={<Landing />} />
        <Route path="account" element={<AccountPage />} />
        <Route
          path="users"
          element={
            <Allow permissions={['users.manage']}>
              <UsersPage />
            </Allow>
          }
        />
        <Route
          path="roles"
          element={
            <Allow permissions={['roles.manage']}>
              <RolesPage />
            </Allow>
          }
        />
        <Route
          path="settings/shop"
          element={
            <Allow permissions={['settings.manage']}>
              <ShopSettingsPage />
            </Allow>
          }
        />
        <Route
          path="settings/branches"
          element={
            <Allow permissions={['branches.manage']}>
              <BranchesPage />
            </Allow>
          }
        />
        <Route
          path="customers"
          element={
            <Allow permissions={['customers.view']}>
              <CustomersPage />
            </Allow>
          }
        />
        <Route
          path="customers/:id"
          element={
            <Allow permissions={['customers.view']}>
              <CustomerPage />
            </Allow>
          }
        />
        <Route
          path="orders"
          element={
            <Allow permissions={['orders.view']}>
              <OrdersPage />
            </Allow>
          }
        />
        <Route
          path="orders/new"
          element={
            <Allow permissions={['orders.create']}>
              <OrderEditorPage />
            </Allow>
          }
        />
        <Route
          path="orders/:id/edit"
          element={
            <Allow permissions={['orders.create']}>
              <OrderEditorPage />
            </Allow>
          }
        />
        <Route
          path="orders/:id"
          element={
            <Allow permissions={['orders.view']}>
              <OrderPage />
            </Allow>
          }
        />
        <Route
          path="orders/:id/revise"
          element={
            <Allow
              permissions={[
                'orders.edit.details',
                'orders.edit.measurements',
                'orders.edit.charges',
              ]}
            >
              <RevisePage />
            </Allow>
          }
        />
        <Route
          path="work"
          element={
            <Allow permissions={['work.view_assigned', 'work.view_all']}>
              <WorkPage />
            </Allow>
          }
        />
        <Route
          path="delivery"
          element={
            <Allow permissions={['work.update_status']}>
              <DeliveryPage />
            </Allow>
          }
        />
        <Route
          path="dashboard"
          element={
            <Allow platform={false}>
              <ShopDashboard />
            </Allow>
          }
        />
        <Route
          path="reports/:name?"
          element={
            <Allow permissions={['reports.view']}>
              <ReportPage />
            </Allow>
          }
        />
        <Route
          path="messages"
          element={
            <Allow permissions={['messages.manage']}>
              <MessagesPage />
            </Allow>
          }
        />
        <Route
          path="settings/messages"
          element={
            <Allow permissions={['messages.manage']}>
              <MessageSettingsPage />
            </Allow>
          }
        />
        <Route
          path="scan"
          element={
            <Allow permissions={['orders.view']}>
              <ScanPage />
            </Allow>
          }
        />
        <Route
          path="settings/integrations"
          element={
            <Allow permissions={['integrations.manage']}>
              <IntegrationsPage />
            </Allow>
          }
        />
        <Route
          path="settings/stages"
          element={
            <Allow permissions={['settings.manage']}>
              <StagesPage />
            </Allow>
          }
        />
        <Route
          path="settings/forms"
          element={
            <Allow permissions={['forms.manage']}>
              <FormsPage />
            </Allow>
          }
        />
        <Route
          path="settings/forms/:id"
          element={
            <Allow permissions={['forms.manage']}>
              <FormBuilderPage />
            </Allow>
          }
        />
        <Route
          path="settings/fields"
          element={
            <Allow permissions={['forms.manage']}>
              <FieldsPage />
            </Allow>
          }
        />
        <Route
          path="wages"
          element={
            <Allow permissions={['wages.manage', 'wages.view_own']}>
              <WagesPage />
            </Allow>
          }
        />
        <Route
          path="audit"
          element={
            <Allow permissions={['audit.view']}>
              <AuditPage />
            </Allow>
          }
        />
        <Route
          path="platform/shops"
          element={
            <Allow platform>
              <PlatformShopsPage />
            </Allow>
          }
        />
        {SHOP_MENU.filter((item) => item.later).map((item) => (
          <Route
            key={item.path}
            path={item.path.slice(1)}
            element={
              <Allow permissions={item.permissions}>
                <ComingLaterPage label={item.label} />
              </Allow>
            }
          />
        ))}
        <Route path="*" element={<NotAllowedPage />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
