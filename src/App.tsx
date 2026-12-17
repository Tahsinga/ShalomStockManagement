import { Navigate, Route, Routes } from 'react-router-dom';
import { lazy, Suspense, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import Layout from '@/components/Layout';
import { ALL_PATHS } from '@/components/nav';
import Login from '@/pages/Login';
import { ForgotPassword, ResetPassword } from '@/pages/PasswordReset';
import Profile from '@/pages/Profile';
import Placeholder from '@/pages/Placeholder';

// Each big page is its own download, so the first visit only fetches what it shows.
const dashboard = () => import('@/pages/Dashboard');
const products = () => import('@/pages/Products');
const Dashboard = lazy(dashboard);
const GoodsReceived = lazy(() => import('@/pages/GoodsReceived'));
const ProductList = lazy(() => products().then((m) => ({ default: m.ProductList })));
const Categories = lazy(() => products().then((m) => ({ default: m.Categories })));
const reports = () => import('@/pages/Reports');
const SalesSummaryPage = lazy(() => reports().then((m) => ({ default: m.SalesSummary })));
const ReceiptsPage = lazy(() => reports().then((m) => ({ default: m.Receipts })));
const SalesByProductsPage = lazy(() => reports().then((m) => ({ default: m.SalesByProducts })));
const SalesByCategoryPage = lazy(() => reports().then((m) => ({ default: m.SalesByCategory })));
const SalesByDiscountsPage = lazy(() => reports().then((m) => ({ default: m.SalesByDiscounts })));
const SalesByPaymentPage = lazy(() => reports().then((m) => ({ default: m.SalesByPayment })));
const TaxesPage = lazy(() => reports().then((m) => ({ default: m.Taxes })));
const ChargesPage = lazy(() => reports().then((m) => ({ default: m.Charges })));
const ShiftsPage = lazy(() => reports().then((m) => ({ default: m.Shifts })));
const SelfHealedPage = lazy(() => reports().then((m) => ({ default: m.SelfHealed })));
const SuspiciousPage = lazy(() => reports().then((m) => ({ default: m.Suspicious })));
const pnl = () => import('@/pages/ProfitLoss');
const ProfitLossPage = lazy(() => pnl().then((m) => ({ default: m.ProfitLoss })));
const ExpensesPage = lazy(() => pnl().then((m) => ({ default: m.Expenses })));
const catalog = () => import('@/pages/Catalog');
const ModifiersPage = lazy(() => catalog().then((m) => ({ default: m.Modifiers })));
const MeasurementsPage = lazy(() => catalog().then((m) => ({ default: m.Measurements })));
const ClassificationCodesPage = lazy(() => catalog().then((m) => ({ default: m.ClassificationCodes })));
const inventory = () => import('@/pages/Inventory');
const AvailableInventoryPage = lazy(() => inventory().then((m) => ({ default: m.AvailableInventory })));
const PurchaseOrdersPage = lazy(() => inventory().then((m) => ({ default: m.PurchaseOrders })));
const PurchaseReturnsPage = lazy(() => inventory().then((m) => ({ default: m.PurchaseReturns })));
const StockAdjustmentsPage = lazy(() => inventory().then((m) => ({ default: m.StockAdjustments })));
const TransfersPage = lazy(() => inventory().then((m) => ({ default: m.Transfers })));
const InventoryCountsPage = lazy(() => inventory().then((m) => ({ default: m.InventoryCounts })));
const ProductionsPage = lazy(() => inventory().then((m) => ({ default: m.Productions })));
const SuppliersPage = lazy(() => inventory().then((m) => ({ default: m.Suppliers })));
const InventoryHistoryPage = lazy(() => inventory().then((m) => ({ default: m.InventoryHistory })));
const InventoryExpiryPage = lazy(() => inventory().then((m) => ({ default: m.InventoryExpiry })));
const InventoryValuationPage = lazy(() => inventory().then((m) => ({ default: m.InventoryValuation })));
const StockReconciliationPage = lazy(() => inventory().then((m) => ({ default: m.StockReconciliation })));
const people = () => import('@/pages/People');
const CustomersPage = lazy(() => people().then((m) => ({ default: m.Customers })));
const LoyaltyPage = lazy(() => people().then((m) => ({ default: m.Loyalty })));
const EmployeesPage = lazy(() => people().then((m) => ({ default: m.Employees })));
const AccessRightsPage = lazy(() => people().then((m) => ({ default: m.AccessRights })));
const OtherStaffPage = lazy(() => people().then((m) => ({ default: m.OtherStaff })));
const StaffCommissionsPage = lazy(() => people().then((m) => ({ default: m.StaffCommissions })));
const AccessLogsPage = lazy(() => people().then((m) => ({ default: m.AccessLogs })));
const CashierMessagesPage = lazy(() => people().then((m) => ({ default: m.CashierMessages })));
const promotions = () => import('@/pages/Promotions');
const DiscountPlansPage = lazy(() => promotions().then((m) => ({ default: m.DiscountPlans })));
const PricingPlansPage = lazy(() => promotions().then((m) => ({ default: m.PricingPlans })));
const PriceChangePage = lazy(() => promotions().then((m) => ({ default: m.PriceChange })));
const settings = () => import('@/pages/SettingsPages');
const FeaturesPage = lazy(() => settings().then((m) => ({ default: m.Features })));
const TaxesAndChargesPage = lazy(() => settings().then((m) => ({ default: m.TaxesAndCharges })));
const DesignReceiptPage = lazy(() => settings().then((m) => ({ default: m.DesignReceipt })));
const PaymentTypesPage = lazy(() => settings().then((m) => ({ default: m.PaymentTypes })));
const CurrenciesPage = lazy(() => settings().then((m) => ({ default: m.Currencies })));
const AddonAppsPage = lazy(() => settings().then((m) => ({ default: m.AddonApps })));
const ShopsPage = lazy(() => settings().then((m) => ({ default: m.Shops })));
const ContactSupportPage = lazy(() => settings().then((m) => ({ default: m.ContactSupport })));
const AboutPage = lazy(() => settings().then((m) => ({ default: m.About })));
// While someone types their password, fetch the page they will see next.
if (window.location.pathname === '/login') window.addEventListener('load', () => void dashboard().catch(() => {}));

const page = (el: ReactNode) => (
  <Suspense
    fallback={
      <div className="flex justify-center p-12 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    }
  >
    {el}
  </Suspense>
);

const BUILT: Record<string, ReactNode> = {
  '/dashboard': <Dashboard />,
  '/inventory/grn': <GoodsReceived />,
  '/products/list': <ProductList />,
  '/products/categories': <Categories />,
  '/profile': <Profile />,
  '/reports/profit-loss': <ProfitLossPage />,
  '/reports/expenses': <ExpensesPage />,
  '/reports/sales-summary': <SalesSummaryPage />,
  '/reports/receipts': <ReceiptsPage />,
  '/reports/sales-by-products': <SalesByProductsPage />,
  '/reports/sales-by-category': <SalesByCategoryPage />,
  '/reports/sales-by-discounts': <SalesByDiscountsPage />,
  '/reports/sales-by-payment': <SalesByPaymentPage />,
  '/reports/taxes': <TaxesPage />,
  '/reports/charges': <ChargesPage />,
  '/reports/shifts': <ShiftsPage />,
  '/reports/self-healed': <SelfHealedPage />,
  '/reports/suspicious': <SuspiciousPage />,
  '/products/modifiers': <ModifiersPage />,
  '/products/measurements': <MeasurementsPage />,
  '/products/classification-codes': <ClassificationCodesPage />,
  '/inventory/available': <AvailableInventoryPage />,
  '/inventory/purchase-orders': <PurchaseOrdersPage />,
  '/inventory/prn': <PurchaseReturnsPage />,
  '/inventory/adjustments': <StockAdjustmentsPage />,
  '/inventory/transfer': <TransfersPage />,
  '/inventory/counts': <InventoryCountsPage />,
  '/inventory/productions': <ProductionsPage />,
  '/inventory/suppliers': <SuppliersPage />,
  '/inventory/history': <InventoryHistoryPage />,
  '/inventory/expiry': <InventoryExpiryPage />,
  '/inventory/valuation': <InventoryValuationPage />,
  '/inventory/reconciliation': <StockReconciliationPage />,
  '/customer/base': <CustomersPage />,
  '/customer/loyalty': <LoyaltyPage />,
  '/users/employees': <EmployeesPage />,
  '/users/access-rights': <AccessRightsPage />,
  '/users/other-staff': <OtherStaffPage />,
  '/users/commissions': <StaffCommissionsPage />,
  '/users/access-logs': <AccessLogsPage />,
  '/messages/cashier': <CashierMessagesPage />,
  '/promotions/discounts': <DiscountPlansPage />,
  '/promotions/pricing': <PricingPlansPage />,
  '/promotions/price-change': <PriceChangePage />,
  '/settings/features': <FeaturesPage />,
  '/settings/taxes': <TaxesAndChargesPage />,
  '/settings/receipt': <DesignReceiptPage />,
  '/settings/payment-types': <PaymentTypesPage />,
  '/settings/currency': <CurrenciesPage />,
  '/settings/addons': <AddonAppsPage />,
  '/settings/shops': <ShopsPage />,
  '/contact-support': <ContactSupportPage />,
  '/about': <AboutPage />,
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
          <Route key={p} path={p} element={page(BUILT[p] ?? <Placeholder />)} />
        ))}
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
