import { lazy, Suspense } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { isBlockedCustomerDevice } from './utils/customerGuard';
import { parsePublicTrackingTarget, resolveAppSurface } from './utils/appRoutes';

const Operations = lazy(() => import('./OperationsApp').then((m) => ({ default: m.OperationsApp })));
const TrackView = lazy(() => import('./components/CustomerTrackView').then((m) => ({ default: m.CustomerTrackView })));
const Inventory = lazy(() => import('./inventory/InventoryApp').then((m) => ({ default: m.InventoryApp })));

function AppSurface() {
  const { pathname, search, hash, hostname } = window.location;
  const surface = resolveAppSurface({ pathname, search, hash, hostname });
  if (isBlockedCustomerDevice(surface, pathname)) {
    return <p className="min-h-screen grid place-items-center p-6 text-center">افتح رابط المتابعة اللي وصلك من المحل تاني.</p>;
  }
  if (surface === 'inventory') return <Inventory />;
  if (surface === 'operations') return <Operations />;

  const { token, mode } = parsePublicTrackingTarget({ pathname, search, hash });
  if (!token) {
    return <p className="min-h-screen grid place-items-center p-6 text-center">رابط المتابعة غير صالح. اطلب رابطًا جديدًا من المحل.</p>;
  }
  return <TrackView token={token} mode={mode} allowAdminBack={false} onRetryLookup={() => window.location.reload()} />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<div className="min-h-screen grid place-items-center">mido optics</div>}>
        <AppSurface />
      </Suspense>
    </ErrorBoundary>
  );
}
