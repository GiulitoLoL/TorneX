import { Navigate, Outlet, Route, Routes } from "react-router";

import AuthProvider from "./auth/AuthProvider";
import {
  getCompetitionManagerToken,
  getTeamCreatorToken,
  useAuthSession,
} from "./auth/auth-session";
import AppVersionGate from "./components/AppVersionGate";
import SessionBar from "./components/SessionBar";
import AccountEmailLinkPage from "./pages/AccountEmailLinkPage";
import AccountEmailRequestPage from "./pages/AccountEmailRequestPage";
import AdminPage from "./pages/AdminPage";
import PublicHomePage from "./pages/PublicHomePage";
import CreateTeamPage from "./pages/CreateTeamPage";
import CreateTournamentPage from "./pages/CreateTournamentPage";
import LoginPage from "./pages/LoginPage";
import MyTeamsPage from "./pages/MyTeamsPage";
import NotFoundPage from "./pages/NotFoundPage";
import NotificationsPage from "./pages/NotificationsPage";
import RankingPage from "./pages/RankingPage";
import RegisterPage from "./pages/RegisterPage";
import TeamDetailPage from "./pages/TeamDetailPage";
import TeamRequestsPage from "./pages/TeamRequestsPage";
import TorneXitosPage from "./pages/TorneXitosPage";
import TeamsPage from "./pages/TeamsPage";
import TournamentDetailPage from "./pages/TournamentDetailPage";
import TournamentMatchesPage from "./pages/TournamentMatchesPage";
import TournamentsPage from "./pages/TournamentsPage";

export default function App() {
  return (
    <AuthProvider>
      <SessionBar />
      <AppVersionGate version={import.meta.env.VITE_APP_VERSION}>
        <AppRoutes />
      </AppVersionGate>
    </AuthProvider>
  );
}

function RequireSession() {
  const { session } = useAuthSession();
  if (session.status === "checking") return null;
  return session.status === "signedIn" ? (
    <Outlet />
  ) : (
    <Navigate to="/login" replace />
  );
}

function RequireCreationAccess({
  resource,
}: {
  resource: "teams" | "tournaments";
}) {
  const { session } = useAuthSession();
  if (session.status === "checking") return null;
  if (session.status !== "signedIn") return <Navigate to="/login" replace />;
  const token =
    resource === "teams"
      ? getTeamCreatorToken(session)
      : getCompetitionManagerToken(session);
  return token ? <Outlet /> : <Navigate to={`/${resource}`} replace />;
}

function RequireAdministrator() {
  const { session } = useAuthSession();
  if (session.status === "checking") return null;
  if (session.status !== "signedIn") return <Navigate to="/login" replace />;
  return session.user.role === "administrador" ? (
    <Outlet />
  ) : (
    <Navigate to="/tournaments" replace />
  );
}

function AppRoutes() {
  const { session } = useAuthSession();
  const isAdministrator =
    session.status === "signedIn" && session.user.role === "administrador";

  return (
    <Routes
      key={session.status === "signedIn" ? session.user.idUsuario : "guest"}
    >
      <Route path="/" element={<PublicHomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route
        path="/forgot-password"
        element={<AccountEmailRequestPage key="reset" purpose="reset" />}
      />
      <Route
        path="/resend-verification"
        element={<AccountEmailRequestPage key="verify" purpose="verify" />}
      />
      <Route
        path="/reset-password"
        element={<AccountEmailLinkPage key="reset" purpose="reset" />}
      />
      <Route
        path="/verify-email"
        element={<AccountEmailLinkPage key="verify" purpose="verify" />}
      />
      <Route path="/teams" element={<TeamsPage />} />
      <Route path="/teams/:id" element={<TeamDetailPage />} />
      <Route path="/ranking" element={<RankingPage />} />
      <Route path="/torne-xitos" element={<TorneXitosPage />} />
      <Route path="/tournaments" element={<TournamentsPage />} />
      <Route
        path="/tournaments/archived"
        element={
          session.status === "checking" ? null : isAdministrator ? (
            <TournamentsPage archived />
          ) : (
            <Navigate to="/tournaments" replace />
          )
        }
      />
      <Route path="/tournaments/:id" element={<TournamentDetailPage />} />
      <Route
        path="/tournaments/:id/matches"
        element={<TournamentMatchesPage />}
      />
      <Route element={<RequireSession />}>
        <Route path="/my-teams" element={<MyTeamsPage />} />
        <Route path="/team-requests" element={<TeamRequestsPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
      </Route>
      <Route element={<RequireCreationAccess resource="teams" />}>
        <Route path="/teams/new" element={<CreateTeamPage />} />
      </Route>
      <Route element={<RequireCreationAccess resource="tournaments" />}>
        <Route path="/tournaments/new" element={<CreateTournamentPage />} />
        <Route path="/my-tournaments" element={<TournamentsPage mine />} />
      </Route>
      <Route element={<RequireAdministrator />}>
        <Route path="/admin" element={<AdminPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
