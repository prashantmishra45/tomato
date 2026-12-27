import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/Layout';
import { AppProvider } from './context/AppContext';
import { ArchitecturePage } from './pages/ArchitecturePage';
import { AuthPage } from './pages/AuthPage';
import { CustomerPage } from './pages/CustomerPage';
import { DemoPage } from './pages/DemoPage';
import { EngineeringPage } from './pages/EngineeringPage';
import { LandingPage } from './pages/LandingPage';
import { OpsPage } from './pages/OpsPage';
import { RestaurantPage } from './pages/RestaurantPage';
import { RiderPage } from './pages/RiderPage';

export function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <AppShell>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/customer" element={<CustomerPage />} />
            <Route path="/restaurant" element={<RestaurantPage />} />
            <Route path="/rider" element={<RiderPage />} />
            <Route path="/ops" element={<OpsPage />} />
            <Route path="/engineering" element={<EngineeringPage />} />
            <Route path="/architecture" element={<ArchitecturePage />} />
            <Route path="/demo" element={<DemoPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </BrowserRouter>
    </AppProvider>
  );
}

export default App;
