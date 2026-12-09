// @ts-nocheck
import React from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { RequireAuth } from "./components/RequireAuth";
import Layout from "./components/Layout";
import LoginPage from "./pages/LoginPage";
import ItemsPage from "./pages/ItemsPage";
import ItemsMasterPage from "./pages/ItemsMasterPage";
import ServiceItemsPage from "./pages/ServiceItemsPage"; // ✅ hàng dịch vụ (không quản tồn)
import RevenuePage from "./pages/RevenuePage";
import InvoicesPage from "./pages/InvoicesPage";
import PartnersPage from "./pages/CustomersPage";
import ChangePasswordPage from "./pages/ChangePasswordPage";
import MachinesPage from "./pages/MachinesPage";
import MachineStocksPage from "./pages/MachineStocksPage";
import StockCountListPage from "./pages/StockCountListPage";
import StockCountDetailPage from "./pages/StockCountDetailPage";
import StockOpeningImportPage from "./pages/StockOpeningImportPage";
import PartStocksPage from "./pages/PartStocksPage";
import UserManagementPage from "./pages/UserManagementPage";
// ✅ tải riêng khi mở trang (thư viện PDF/Word khá nặng, không làm chậm các trang khác)
const TranslatePage = React.lazy(() => import("./pages/TranslatePage"));
const AiWriterPage = React.lazy(() => import("./pages/AiWriterPage"));
const MktPage = React.lazy(() => import("./pages/MktPage")); // ✅ Hàng chờ MKT (clip AI từ video thô)
import CustomerDetailPage from "./pages/CustomerDetailPage";
import InvoicePrintPage from "./pages/InvoicePrintPage";
import InvoiceDetailPage from "./pages/InvoiceDetailPage";
import ReceivablesReport from "./pages/ReceivablesReportPage";
import PaymentsMissingAccountPage from "./pages/PaymentsMissingAccountPage";
import CashbookPage from "./pages/CashbookPage";
import DepositsPage from "./pages/DepositsPage";
import StockBackordersPage from "./pages/StockBackordersPage";
import PartnerMergePage from "./pages/PartnerMergePage";
import SalesReturnsPage from "./pages/SalesReturnsPage";
import SalesReturnFormPage from "./pages/SalesReturnFormPage";
import LedgerPage from "./pages/LedgerPage";
import SalesLedgerReportPage from "./pages/SalesLedgerReportPage";
import TechCommissionPage from "./pages/TechCommissionPage"; // ✅ hoa hồng kỹ thuật (kế toán)
import ReorderPage from "./pages/ReorderPage"; // ✅ gợi ý nhập hàng
import SystemBackupPage from "./pages/SystemBackupPage"; // ✅ sao lưu & hệ thống (admin)
import PaymentAccountsPage from "./pages/PaymentAccountsPage";
import MySalesDashboardPage from "./pages/MySalesDashboardPage";
import MyDebtsPage from "./pages/MyDebtsPage";
import PeriodClosePage from "./pages/PeriodClosePage"; // ✅ chốt sổ kế toán (quản trị) // ✅ công nợ của tôi + báo đã thu (nhân viên)
import AuditLogsPage from "./pages/AuditLogsPage";
import StockInOutReportPage from "./pages/StockInOutReportPage";
import StockReconcilePage from "./pages/StockReconcilePage"; // ✅ đối soát tồn thực tế (file Excel) với hệ thống
import InvoiceStatusAdminPage from "./pages/InvoiceStatusAdminPage";
import InvoiceTracePage from "./pages/InvoiceTracePage"; // ✅ NEW: truy xuất hóa đơn theo mã sản phẩm
import QuoteDocumentsPage from "./pages/QuoteDocumentsPage";
import MachineVideosPage from "./pages/MachineVideosPage";
import ManualFilesPage from "./pages/ManualFilesPage";
import ManualCreatePage from "./pages/ManualCreatePage";
import PublicMachineVideoPage from "./pages/PublicMachineVideoPage"; // ✅ trang chia sẻ công khai, không đăng nhập
// ✅ NEW: movements page
import MovementsPage from "./pages/MovementsPage";
import AnalyticsPage from "./pages/AnalyticsPage";
import MachineImagesPage from "./pages/MachineImagesPage";
// ✅ NEW: best sellers report
import BestSellersReportPage from "./pages/BestSellersReportPage";

// ✅ NEW: simple role guard (admin/accountant only)
import { useAuth } from "./context/AuthContext";
import CustomersPage from "./pages/CustomersPage";
const RequireRole: React.FC<{ roles: string[]; children: any }> = ({ roles, children }) => {
  const { user } = useAuth();
  const role = user?.role;
  if (!role) return <Navigate to="/login" replace />;
  if (!roles.includes(role)) return <Navigate to="/" replace />;
  return children;
};

const App: React.FC = () => {
  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />

        <Route
          path="/"
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="/part-stocks" replace />} />

          {/* master */}
          <Route path="items" element={<ItemsPage />} />
          <Route path="items-master" element={<ItemsMasterPage />} />
          <Route path="partners" element={<CustomersPage />} />
          <Route
            path="system"
            element={
              <RequireRole roles={["admin"]}>
                <SystemBackupPage />
              </RequireRole>
            }
          />
          <Route
            path="partners/merge"
            element={
              <RequireRole roles={["admin"]}>
                <PartnerMergePage />
              </RequireRole>
            }
          />
          <Route path="partners/:id" element={<CustomerDetailPage />} />
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
          <Route path="quote-documents" element={<QuoteDocumentsPage />} />
          <Route path="machine-videos" element={<MachineVideosPage />} />
          <Route path="manual-files" element={<ManualFilesPage />} />
          <Route path="manual-files/new" element={<ManualCreatePage />} />
          <Route path="machine-images" element={<MachineImagesPage />} />
          <Route
            path="ai-writer"
            element={
              <React.Suspense fallback={<div className="p-4 text-slate-500">Đang tải…</div>}>
                <AiWriterPage />
              </React.Suspense>
            }
          />
          <Route
            path="translate"
            element={
              <React.Suspense fallback={<div className="p-4 text-slate-500">Đang tải…</div>}>
                <TranslatePage />
              </React.Suspense>
            }
          />
          {["mkt", "mkt/:id"].map((p) => (
            <Route
              key={p}
              path={p}
              element={
                <RequireRole roles={["admin"]}>
                  <React.Suspense fallback={<div className="p-4 text-slate-500">Đang tải…</div>}>
                    <MktPage />
                  </React.Suspense>
                </RequireRole>
              }
            />
          ))}
          {/* invoices */}
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="invoices/new" element={<InvoiceDetailPage />} />
          <Route path="invoices/:id" element={<InvoiceDetailPage />} />
          <Route path="invoice-status" element={<InvoiceStatusAdminPage />} />

          {/* ✅ NEW: movements (admin | accountant only) */}
          <Route
            path="movements"
            element={
              <RequireRole roles={["admin", "accountant"]}>
                <MovementsPage />
              </RequireRole>
            }
          />

          {/* returns */}
          <Route path="sales-returns" element={<SalesReturnsPage />} />
          <Route path="sales-returns/new" element={<SalesReturnFormPage />} />
          <Route path="sales-returns/:id" element={<SalesReturnFormPage />} />

          {/* stocks */}
          <Route path="part-stocks" element={<PartStocksPage />} />
          <Route path="stock-counts" element={<StockCountListPage />} />
          <Route path="stock-counts/:id" element={<StockCountDetailPage />} />
          <Route
            path="stock-reconcile"
            element={
              <RequireRole roles={["admin", "accountant"]}>
                <StockReconcilePage />
              </RequireRole>
            }
          />
          <Route path="stock-import-opening" element={<StockOpeningImportPage />} />
          <Route
            path="service-items"
            element={
              <RequireRole roles={["admin", "accountant"]}>
                <ServiceItemsPage />
              </RequireRole>
            }
          />

          {/* machines */}
          <Route path="machines" element={<MachinesPage />} />
          <Route path="machine-stocks" element={<MachineStocksPage />} />

          {/* users */}
          <Route path="users" element={<UserManagementPage />} />
          <Route path="change-password" element={<ChangePasswordPage />} />

          {/* reports */}
          <Route
            path="revenue"
            element={
              <RequireRole roles={["admin", "accountant"]}>
                <RevenuePage />
              </RequireRole>
            }
          />
          <Route path="debts/by-sale" element={<ReceivablesReport />} />
          <Route path="reports/ledger" element={<LedgerPage />} />
          <Route path="reports/sales-ledger" element={<SalesLedgerReportPage />} />
          <Route
            path="reports/reorder"
            element={
              <RequireRole roles={["admin", "accountant"]}>
                <ReorderPage />
              </RequireRole>
            }
          />
          <Route
            path="reports/tech-commission"
            element={
              <RequireRole roles={["admin", "accountant"]}>
                <TechCommissionPage />
              </RequireRole>
            }
          />
          <Route path="payment-accounts" element={<PaymentAccountsPage />} />
          <Route
            path="stock-backorders"
            element={
              <RequireRole roles={["admin", "accountant"]}>
                <StockBackordersPage />
              </RequireRole>
            }
          />
          <Route
            path="cashbook"
            element={
              <RequireRole roles={["admin", "accountant"]}>
                <CashbookPage />
              </RequireRole>
            }
          />
          <Route
            path="deposits"
            element={
              <RequireRole roles={["admin", "accountant", "staff"]}>
                <DepositsPage />
              </RequireRole>
            }
          />
          <Route
            path="payments/missing-account"
            element={
              <RequireRole roles={["admin", "accountant"]}>
                <PaymentsMissingAccountPage />
              </RequireRole>
            }
          />
          <Route path="/me/sales" element={<MySalesDashboardPage />} />
          <Route path="/me/debts" element={<MyDebtsPage />} />
          <Route
            path="period-close"
            element={
              <RequireRole roles={["admin"]}>
                <PeriodClosePage />
              </RequireRole>
            }
          />
          <Route path="audit-logs" element={<AuditLogsPage />} />
          <Route path="reports/stock-inout" element={<StockInOutReportPage />} />
          {/* ✅ NEW: truy xuất hóa đơn theo mã sản phẩm */}
          <Route path="reports/invoice-trace" element={<InvoiceTracePage />} />
          {/* ✅ NEW: thống kê lượt truy cập web (admin only) */}
          <Route
            path="analytics"
            element={
              <RequireRole roles={["admin"]}>
                <AnalyticsPage />
              </RequireRole>
            }
          />
          {/* ✅ NEW: hàng bán chạy (admin only) */}
          <Route
            path="reports/best-sellers"
            element={
              <RequireRole roles={["admin"]}>
                <BestSellersReportPage />
              </RequireRole>
            }
          />
        </Route>

        <Route path="invoices/:id/print" element={<InvoicePrintPage />} />

        {/* ✅ Link chia sẻ video cho khách — công khai, KHÔNG bọc trong RequireAuth */}
        <Route path="/s/:token" element={<PublicMachineVideoPage />} />

        <Route path="*" element={<div className="p-4">404 Not Found</div>} />
      </Routes>
    </>
  );
};

export default App;