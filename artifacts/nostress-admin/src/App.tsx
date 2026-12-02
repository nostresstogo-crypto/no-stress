import { Switch, Route, Router as WouterRouter, useLocation, Redirect } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";

import Login from "@/pages/Login";
import SetPassword from "@/pages/SetPassword";
import Dashboard from "@/pages/Dashboard";
import Partners from "@/pages/Partners";
import DeletionRequests from "@/pages/DeletionRequests";
import Publications from "@/pages/Publications";
import Venues from "@/pages/Venues";
import Statistics from "@/pages/Statistics";
import Profile from "@/pages/Profile";
import Settings from "@/pages/Settings";
import Managers from "@/pages/Managers";
import Users from "@/pages/Users";
import Reviews from "@/pages/Reviews";
import Notifications from "@/pages/Notifications";
import VenueVideoAds from "@/pages/VenueVideoAds";

const queryClient = new QueryClient();

function ProtectedRoute({ component: Component, superAdminOnly = false }: { component: React.ComponentType; superAdminOnly?: boolean }) {
  const { admin, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!admin) {
    return <Redirect to="/login" />;
  }

  if (superAdminOnly && admin.role !== "superadmin") {
    return <Redirect to="/dashboard" />;
  }

  return <Component />;
}

function Router() {
  const { admin, isLoading } = useAuth();

  return (
    <Switch>
      <Route path="/login">
        {!isLoading && admin ? <Redirect to="/dashboard" /> : <Login />}
      </Route>
      <Route path="/set-password">
        <SetPassword />
      </Route>
      <Route path="/dashboard">
        <ProtectedRoute component={Dashboard} />
      </Route>
      <Route path="/partenaires">
        <ProtectedRoute component={Partners} />
      </Route>
      <Route path="/publications">
        <ProtectedRoute component={Publications} />
      </Route>
      <Route path="/publicites-lieux">
        <ProtectedRoute component={VenueVideoAds} />
      </Route>
      <Route path="/lieux">
        <ProtectedRoute component={Venues} />
      </Route>
      <Route path="/suppressions">
        <ProtectedRoute component={DeletionRequests} superAdminOnly />
      </Route>
      <Route path="/statistiques">
        <ProtectedRoute component={Statistics} superAdminOnly />
      </Route>
      <Route path="/gestionnaires">
        <ProtectedRoute component={Managers} superAdminOnly />
      </Route>
      <Route path="/parametres">
        <ProtectedRoute component={Settings} superAdminOnly />
      </Route>
      <Route path="/utilisateurs">
        <ProtectedRoute component={Users} />
      </Route>
      <Route path="/avis">
        <ProtectedRoute component={Reviews} />
      </Route>
      <Route path="/notifications">
        <ProtectedRoute component={Notifications} />
      </Route>
      <Route path="/profil">
        <ProtectedRoute component={Profile} />
      </Route>
      <Route path="/">
        {!isLoading && admin ? <Redirect to="/dashboard" /> : <Redirect to="/login" />}
      </Route>
      <Route>
        <Redirect to="/" />
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <Toaster />
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
