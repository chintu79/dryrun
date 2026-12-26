import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Layout } from "./components/Layout";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AuthPage } from "./pages/AuthPage";
import { QuestionHubPage } from "./pages/QuestionHubPage";
import { RoomsPage } from "./pages/RoomsPage";
import { UserPage } from "./pages/UserPage";

// Lazy-load heavy routes (Monaco, Sandpack, Excalidraw, LiveKit)
const AttemptWorkspacePage = lazy(() =>
  import("./pages/AttemptWorkspacePage").then((m) => ({
    default: m.AttemptWorkspacePage,
  }))
);
const CallTunnelPage = lazy(() =>
  import("./pages/CallTunnelPage").then((m) => ({
    default: m.CallTunnelPage,
  }))
);
const EvaluationReportPage = lazy(() =>
  import("./pages/EvaluationReportPage").then((m) => ({
    default: m.EvaluationReportPage,
  }))
);
const InterviewsPage = lazy(() =>
  import("./pages/InterviewsPage").then((m) => ({
    default: m.InterviewsPage,
  }))
);
const QuestionBuilderPage = lazy(() =>
  import("./pages/QuestionBuilderPage").then((m) => ({
    default: m.QuestionBuilderPage,
  }))
);

function PageLoader() {
  return (
    <div className="min-h-[60vh] bg-[#0B0F17] text-[#94A3B8] flex items-center justify-center gap-2 text-sm">
      <Loader2 className="w-4 h-4 animate-spin text-[#38BDF8]" />
      Loading workspace...
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-[#94A3B8] flex items-center justify-center gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-[#38BDF8]" />
        Loading PeerPrep...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/login" element={<AuthPage />} />
            <Route
              element={
                <RequireAuth>
                  <Layout />
                </RequireAuth>
              }
            >
              <Route path="/rooms" element={<RoomsPage />} />
              <Route path="/rooms/:roomId" element={<QuestionHubPage />} />
              <Route
                path="/rooms/:roomId/questions/new"
                element={<QuestionBuilderPage />}
              />
              <Route
                path="/rooms/:roomId/questions/:questionId/edit"
                element={<QuestionBuilderPage />}
              />
              <Route path="/profile" element={<UserPage />} />
            <Route
              path="/settings"
              element={<Navigate to="/profile?tab=ai" replace />}
            />
            <Route
              path="/rooms/:roomId/history"
              element={<Navigate to="/profile?tab=history" replace />}
            />
              <Route path="/interviews" element={<InterviewsPage />} />
              <Route
                path="/attempts/:attemptId/report"
                element={<EvaluationReportPage />}
              />
            </Route>

            <Route
              path="/attempts/:attemptId"
              element={
                <RequireAuth>
                  <AttemptWorkspacePage />
                </RequireAuth>
              }
            />
            <Route
              path="/call/:sessionId"
              element={
                <RequireAuth>
                  <CallTunnelPage />
                </RequireAuth>
              }
            />
            <Route path="/" element={<Navigate to="/rooms" replace />} />
            <Route path="*" element={<Navigate to="/rooms" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}
