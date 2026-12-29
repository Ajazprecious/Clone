import Payment from "./pages/Payment";
import VerifyEmail from "./pages/VerifyEmail";
import ResetPassword from "./pages/ResetPassword";
import "./App.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "sonner";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { queryClientInstance } from "@/lib/query-client";
import { watchLiveUpdates } from "@/lib/live-updates";
import UpdatePrompt from "@/components/UpdatePrompt";
import { useEffect, lazy, Suspense } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import {
  BrowserRouter as Router,
  Route,
  Routes,
  Navigate,
  useLocation,
} from "react-router-dom";
import PageNotFound from "./lib/PageNotFound";
import { AuthProvider, useAuth } from "@/lib/AuthContext";
import Layout from "./Layout";

import CustomerHome from "./pages/CustomerHome";
import Onboarding from "./pages/Onboarding";
import Login from "./pages/Login";
const Home = lazy(() => import("./pages/Home"));
const RestaurantDetail = lazy(() => import("./pages/RestaurantDetail"));
const Cart = lazy(() => import("./pages/Cart"));
const Checkout = lazy(() => import("./pages/Checkout"));
const OrderConfirmation = lazy(() => import("./pages/OrderConfirmation"));
const OrderHistory = lazy(() => import("./pages/OrderHistory"));
const Notifications = lazy(() => import("./pages/Notifications"));
const CustomerSettings = lazy(() => import("./pages/CustomerSettings"));
const DeleteAccount = lazy(() => import("./pages/DeleteAccount"));
const LiveChat = lazy(() => import("./pages/LiveChat"));
const Promos = lazy(() => import("./pages/Promos"));
const Referral = lazy(() => import("./pages/Referral"));
const Profile = lazy(() => import("./pages/Profile"));
const CustomerSupport = lazy(() => import("./pages/CustomerSupport"));

const RestaurantSetup = lazy(() => import("./pages/RestaurantSetup"));
const DashboardHome = lazy(() => import("./pages/DashboardHome"));
const DashboardMenu = lazy(() => import("./pages/DashboardMenu"));
const DashboardOrders = lazy(() => import("./pages/DashboardOrders"));
const DashboardAnalytics = lazy(() => import("./pages/DashboardAnalytics"));
const DashboardSettings = lazy(() => import("./pages/DashboardSettings"));

const RiderHome = lazy(() => import("./pages/RiderHome"));
const RiderDashboard = lazy(() => import("./pages/RiderDashboard"));
const RiderDelivery = lazy(() => import("./pages/RiderDelivery"));

const SuperAdminDashboard = lazy(() => import("./pages/SuperAdminDashboard"));
const SuperAdminRestaurants = lazy(
  () => import("./pages/SuperAdminRestaurants"),
);
const SuperAdminOrders = lazy(() => import("./pages/SuperAdminOrders"));
const SuperAdminUsers = lazy(() => import("./pages/SuperAdminUsers"));
const SuperAdminMessages = lazy(() => import("./pages/SuperAdminMessages"));
const SuperAdminRiders = lazy(() => import("./pages/SuperAdminRiders"));
const SuperAdminDrinks = lazy(() => import("./pages/SuperAdminDrinks"));
const SuperAdminDrinkOrders = lazy(
  () => import("./pages/SuperAdminDrinkOrders"),
);
const SuperAdminCancelledOrders = lazy(
  () => import("./pages/SuperAdminCancelledOrders"),
);
const SuperAdminReports = lazy(() => import("./pages/SuperAdminReports"));
const SuperAdminRiderComplaints = lazy(
  () => import("./pages/SuperAdminRiderComplaints"),
);
const SuperAdminSupport = lazy(() => import("./pages/SuperAdminSupport"));
const AdminLiveChat = lazy(() => import("./pages/AdminLiveChat"));
const SuperAdminMenuMarketing = lazy(
  () => import("./pages/SuperAdminMenuMarketing"),
);
const Chefs = lazy(() => import("./pages/Chefs"));
const SuperAdminChefs = lazy(() => import("./pages/SuperAdminChefs"));
const SuperAdminPromoBanners = lazy(
  () => import("./pages/SuperAdminPromoBanners"),
);
const SuperAdminAllMenus = lazy(() => import("./pages/SuperAdminAllMenus"));
const SuperAdminPromoCode = lazy(() => import("./pages/SuperAdminPromoCode"));
const SuperAdminFeeSettings = lazy(
  () => import("./pages/SuperAdminFeeSettings"),
);
const SuperAdminReferralReviews = lazy(
  () => import("./pages/SuperAdminReferralReviews"),
);
const SuperAdminBroadcast = lazy(() => import("./pages/SuperAdminBroadcast"));
const ChefDetail = lazy(() => import("./pages/ChefDetail"));
const ChefSetup = lazy(() => import("./pages/ChefSetup"));

// Shown for a split second while a screen's code downloads the first time
const RouteFallback = () => (
  <div className="fixed inset-0 flex items-center justify-center bg-white">
    <div className="w-7 h-7 border-[3px] border-gray-200 border-t-[#F5B700] rounded-full animate-spin" />
  </div>
);

// Download the screens customers open most, in the background, right after start-up,
// so tapping into them is instant.
const prefetchCustomerScreens = () => {
  const run = () =>
    [
      () => import("./pages/RestaurantDetail"),
      () => import("./pages/Cart"),
      () => import("./pages/Checkout"),
      () => import("./pages/OrderHistory"),
      () => import("./pages/CustomerSettings"),
      () => import("./pages/Notifications"),
      () => import("./pages/Promos"),
      () => import("./pages/OrderConfirmation"),
      () => import("./pages/Profile"),
      () => import("./pages/Chefs"),
    ].forEach((load, i) => setTimeout(() => load().catch(() => {}), i * 150));
  if ("requestIdleCallback" in window)
    window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
};

const LayoutWrapper = ({ children, currentPageName }) => {
  return <Layout currentPageName={currentPageName}>{children}</Layout>;
};

const AuthenticatedApp = () => {
  const location = useLocation();
  const {
    user,
    isLoadingAuth,
    isLoadingPublicSettings,
    authError,
    isAuthenticated,
    navigateToLogin,
  } = useAuth();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let listener;
    const openReferralLink = ({ url }) => {
      try {
        const parsed = new URL(url);
        const code =
          parsed.searchParams.get("ref") ||
          parsed.searchParams.get("referral_code");
        if (!code) return;
        sessionStorage.setItem("fooda-referral-code", code);
        window.location.assign(
          "/Login?mode=signup&ref=" + encodeURIComponent(code),
        );
      } catch {
        /* Ignore unrelated native URLs. */
      }
    };
    CapacitorApp.addListener("appUrlOpen", openReferralLink).then((value) => {
      listener = value;
    });
    CapacitorApp.getLaunchUrl()
      .then((value) => value?.url && openReferralLink({ url: value.url }))
      .catch(() => {});
    return () => listener?.remove();
  }, []);

  // Public marketing landing page: do not block it on customer authentication.
  // Authenticated app routes below keep their existing auth checks.
  if (location.pathname === "/" || location.pathname === "/Home") {
    return (
      <Suspense fallback={<RouteFallback />}>
        <Home />
      </Suspense>
    );
  }

  // The login screen never needs to wait for the "who is logged in" check
  if (typeof window !== "undefined" && window.location.pathname === "/Login") {
    return <Login />;
  }

  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  if (authError?.type === "connection")
    return (
      <div className="p-8 text-center">
        <h1>Unable to connect</h1>
        <p>{authError.message}</p>
        <button onClick={() => window.location.reload()}>Try again</button>
      </div>
    );

  const adminRoute =
    location.pathname.startsWith("/SuperAdmin") ||
    location.pathname === "/AdminLiveChat";
  if (adminRoute && !isAuthenticated)
    return (
      <Navigate
        to={
          "/Login?next=" +
          encodeURIComponent(location.pathname + location.search)
        }
        replace
      />
    );
  if (adminRoute && user?.role !== "admin")
    return (
      <div className="p-8 text-center">
        <h1>Access denied</h1>
        <p>This page requires an administrator account.</p>
        <a href="/CustomerHome">Back to home</a>
      </div>
    );

  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/Login" element={<Login />} />
        <Route path="/Payment" element={<Payment />} />
        <Route path="/VerifyEmail" element={<VerifyEmail />} />
        <Route path="/ResetPassword" element={<ResetPassword />} />
        <Route
          path="/CustomerHome"
          element={
            <LayoutWrapper currentPageName="CustomerHome">
              <CustomerHome />
            </LayoutWrapper>
          }
        />
        <Route
          path="/Promos"
          element={
            <LayoutWrapper currentPageName="Promos">
              <Promos />
            </LayoutWrapper>
          }
        />
        <Route
          path="/Referral"
          element={
            <LayoutWrapper currentPageName="Referral">
              <Referral />
            </LayoutWrapper>
          }
        />
        <Route
          path="/Onboarding"
          element={
            <LayoutWrapper currentPageName="Onboarding">
              <Onboarding />
            </LayoutWrapper>
          }
        />
        <Route
          path="/Home"
          element={
            <LayoutWrapper currentPageName="Home">
              <Home />
            </LayoutWrapper>
          }
        />
        <Route
          path="/RestaurantDetail"
          element={
            <LayoutWrapper currentPageName="RestaurantDetail">
              <RestaurantDetail />
            </LayoutWrapper>
          }
        />
        <Route
          path="/Cart"
          element={
            <LayoutWrapper currentPageName="Cart">
              <Cart />
            </LayoutWrapper>
          }
        />
        <Route
          path="/Checkout"
          element={
            <LayoutWrapper currentPageName="Checkout">
              <Checkout />
            </LayoutWrapper>
          }
        />
        <Route
          path="/OrderConfirmation"
          element={
            <LayoutWrapper currentPageName="OrderConfirmation">
              <OrderConfirmation />
            </LayoutWrapper>
          }
        />
        <Route
          path="/OrderHistory"
          element={
            <LayoutWrapper currentPageName="OrderHistory">
              <OrderHistory />
            </LayoutWrapper>
          }
        />
        <Route
          path="/Notifications"
          element={
            <LayoutWrapper currentPageName="Notifications">
              <Notifications />
            </LayoutWrapper>
          }
        />
        <Route
          path="/CustomerSettings"
          element={
            <LayoutWrapper currentPageName="CustomerSettings">
              <CustomerSettings />
            </LayoutWrapper>
          }
        />
        <Route
          path="/DeleteAccount"
          element={
            <LayoutWrapper currentPageName="DeleteAccount">
              <DeleteAccount />
            </LayoutWrapper>
          }
        />
        <Route
          path="/LiveChat"
          element={
            <LayoutWrapper currentPageName="LiveChat">
              <LiveChat />
            </LayoutWrapper>
          }
        />
        <Route
          path="/Profile"
          element={
            <LayoutWrapper currentPageName="Profile">
              <Profile />
            </LayoutWrapper>
          }
        />
        <Route
          path="/CustomerSupport"
          element={
            <LayoutWrapper currentPageName="CustomerSupport">
              <CustomerSupport />
            </LayoutWrapper>
          }
        />
        <Route
          path="/RestaurantSetup"
          element={
            <LayoutWrapper currentPageName="RestaurantSetup">
              <RestaurantSetup />
            </LayoutWrapper>
          }
        />
        <Route
          path="/DashboardHome"
          element={
            <LayoutWrapper currentPageName="DashboardHome">
              <DashboardHome />
            </LayoutWrapper>
          }
        />
        <Route
          path="/DashboardMenu"
          element={
            <LayoutWrapper currentPageName="DashboardMenu">
              <DashboardMenu />
            </LayoutWrapper>
          }
        />
        <Route
          path="/DashboardOrders"
          element={
            <LayoutWrapper currentPageName="DashboardOrders">
              <DashboardOrders />
            </LayoutWrapper>
          }
        />
        <Route
          path="/DashboardAnalytics"
          element={
            <LayoutWrapper currentPageName="DashboardAnalytics">
              <DashboardAnalytics />
            </LayoutWrapper>
          }
        />
        <Route
          path="/DashboardSettings"
          element={
            <LayoutWrapper currentPageName="DashboardSettings">
              <DashboardSettings />
            </LayoutWrapper>
          }
        />
        <Route
          path="/RiderHome"
          element={
            <LayoutWrapper currentPageName="RiderHome">
              <RiderHome />
            </LayoutWrapper>
          }
        />
        <Route
          path="/RiderDashboard"
          element={
            <LayoutWrapper currentPageName="RiderDashboard">
              <RiderDashboard />
            </LayoutWrapper>
          }
        />
        <Route
          path="/RiderDelivery"
          element={
            <LayoutWrapper currentPageName="RiderDelivery">
              <RiderDelivery />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminDashboard"
          element={
            <LayoutWrapper currentPageName="SuperAdminDashboard">
              <SuperAdminDashboard />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminRestaurants"
          element={
            <LayoutWrapper currentPageName="SuperAdminRestaurants">
              <SuperAdminRestaurants />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminOrders"
          element={
            <LayoutWrapper currentPageName="SuperAdminOrders">
              <SuperAdminOrders />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminUsers"
          element={
            <LayoutWrapper currentPageName="SuperAdminUsers">
              <SuperAdminUsers />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminMessages"
          element={
            <LayoutWrapper currentPageName="SuperAdminMessages">
              <SuperAdminMessages />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminRiders"
          element={
            <LayoutWrapper currentPageName="SuperAdminRiders">
              <SuperAdminRiders />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminDrinks"
          element={
            <LayoutWrapper currentPageName="SuperAdminDrinks">
              <SuperAdminDrinks />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminDrinkOrders"
          element={
            <LayoutWrapper currentPageName="SuperAdminDrinkOrders">
              <SuperAdminDrinkOrders />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminCancelledOrders"
          element={
            <LayoutWrapper currentPageName="SuperAdminCancelledOrders">
              <SuperAdminCancelledOrders />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminReports"
          element={
            <LayoutWrapper currentPageName="SuperAdminReports">
              <SuperAdminReports />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminRiderComplaints"
          element={
            <LayoutWrapper currentPageName="SuperAdminRiderComplaints">
              <SuperAdminRiderComplaints />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminSupport"
          element={
            <LayoutWrapper currentPageName="SuperAdminSupport">
              <SuperAdminSupport />
            </LayoutWrapper>
          }
        />
        <Route
          path="/AdminLiveChat"
          element={
            <LayoutWrapper currentPageName="AdminLiveChat">
              <AdminLiveChat />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminMenuMarketing"
          element={
            <LayoutWrapper currentPageName="SuperAdminMenuMarketing">
              <SuperAdminMenuMarketing />
            </LayoutWrapper>
          }
        />
        <Route
          path="/Chefs"
          element={
            <LayoutWrapper currentPageName="Chefs">
              <Chefs />
            </LayoutWrapper>
          }
        />
        <Route
          path="/ChefDetail"
          element={
            <LayoutWrapper currentPageName="ChefDetail">
              <ChefDetail />
            </LayoutWrapper>
          }
        />
        <Route
          path="/ChefSetup"
          element={
            <LayoutWrapper currentPageName="ChefSetup">
              <ChefSetup />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminChefs"
          element={
            <LayoutWrapper currentPageName="SuperAdminChefs">
              <SuperAdminChefs />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminPromoBanners"
          element={
            <LayoutWrapper currentPageName="SuperAdminPromoBanners">
              <SuperAdminPromoBanners />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminAllMenus"
          element={
            <LayoutWrapper currentPageName="SuperAdminAllMenus">
              <SuperAdminAllMenus />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminPromoCode"
          element={
            <LayoutWrapper currentPageName="SuperAdminPromoCode">
              <SuperAdminPromoCode />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminFeeSettings"
          element={
            <LayoutWrapper currentPageName="SuperAdminFeeSettings">
              <SuperAdminFeeSettings />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminReferralReviews"
          element={
            <LayoutWrapper currentPageName="SuperAdminReferralReviews">
              <SuperAdminReferralReviews />
            </LayoutWrapper>
          }
        />
        <Route
          path="/SuperAdminBroadcast"
          element={
            <LayoutWrapper currentPageName="SuperAdminBroadcast">
              <SuperAdminBroadcast />
            </LayoutWrapper>
          }
        />
        <Route path="*" element={<PageNotFound />} />
      </Routes>
    </Suspense>
  );
};

function App() {
  useEffect(() => {
    prefetchCustomerScreens();
  }, []);

  // Keep the phone's status-bar colour in step with the app's light/dark theme
  useEffect(() => {
    const sync = () => {
      const cls = document.documentElement.classList;
      const color = cls.contains("gold-top")
        ? "#F5B700"
        : cls.contains("dark")
          ? "#131211"
          : "#ffffff";
      document
        .querySelectorAll('meta[name="theme-color"]')
        .forEach((m) => m.setAttribute("content", color));
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => obs.disconnect();
  }, []);
  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <LiveUpdateSync />
        <Router>
          <AuthenticatedApp />
        </Router>
        <Toaster />
        <SonnerToaster position="top-center" richColors closeButton />
        {/* Solid strip behind the phone's clock and battery so content never scrolls under them */}
        <div className="status-shield" aria-hidden="true" />
        <UpdatePrompt />
      </QueryClientProvider>
    </AuthProvider>
  );
}

function LiveUpdateSync() {
  const queryClient = useQueryClient();
  useEffect(() => watchLiveUpdates(queryClient), [queryClient]);
  return null;
}

export default App;
