import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { DashboardSkeleton, PageSkeleton } from './components/Skeletons';

// Code-split every major route so initial dashboard paint excludes unused pages & Recharts.
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ShipmentsPage = lazy(() => import('./pages/ShipmentsPage').then((m) => ({ default: m.ShipmentsPage })));
const ShipmentDetailsPage = lazy(() => import('./pages/ShipmentDetailsPage').then((m) => ({ default: m.ShipmentDetailsPage })));
const ConversationsPage = lazy(() => import('./pages/ConversationsPage').then((m) => ({ default: m.ConversationsPage })));
const AgentMonitorPage = lazy(() => import('./pages/AgentMonitorPage').then((m) => ({ default: m.AgentMonitorPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const TmsMonitorPage = lazy(() => import('./pages/TmsMonitorPage').then((m) => ({ default: m.TmsMonitorPage })));
const BrandsPage = lazy(() => import('./pages/BrandsPage').then((m) => ({ default: m.BrandsPage })));
const EscalationsPage = lazy(() => import('./pages/EscalationsPage').then((m) => ({ default: m.EscalationsPage })));
const EvaluationPage = lazy(() => import('./pages/EvaluationPage').then((m) => ({ default: m.EvaluationPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

export default function App() {
  return (
    <ErrorBoundary fallbackTitle="Application failed to render">
      <Layout>
        <ErrorBoundary fallbackTitle="Unable to load this view">
          <Suspense fallback={<PageSkeleton />}>
            <Routes>
              <Route
                path="/"
                element={
                  <Suspense fallback={<DashboardSkeleton />}>
                    <DashboardPage />
                  </Suspense>
                }
              />
              <Route path="/shipments" element={<ShipmentsPage />} />
              <Route path="/shipments/:id" element={<ShipmentDetailsPage />} />
              <Route path="/conversations" element={<ConversationsPage />} />
              <Route path="/conversations/:id" element={<ConversationsPage />} />
              <Route path="/agent-monitor" element={<AgentMonitorPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              <Route path="/tms-monitor" element={<TmsMonitorPage />} />
              <Route path="/brands" element={<BrandsPage />} />
              <Route path="/escalations" element={<EscalationsPage />} />
              <Route path="/evaluation" element={<EvaluationPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </Layout>
    </ErrorBoundary>
  );
}
