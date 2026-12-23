import { HashRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import { AppShell } from './components/layout/AppShell';

const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const ProjectsPage = lazy(() =>
  import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })),
);
const NewProjectPage = lazy(() =>
  import('./pages/NewProjectPage').then((m) => ({ default: m.NewProjectPage })),
);
const WorkspacePage = lazy(() =>
  import('./pages/WorkspacePage').then((m) => ({ default: m.WorkspacePage })),
);
const EditorPage = lazy(() =>
  import('./pages/EditorPage').then((m) => ({ default: m.EditorPage })),
);
const PreviewPage = lazy(() =>
  import('./pages/PreviewPage').then((m) => ({ default: m.PreviewPage })),
);
const SandboxPage = lazy(() =>
  import('./pages/SandboxPage').then((m) => ({ default: m.SandboxPage })),
);
const TestingPage = lazy(() =>
  import('./pages/TestingPage').then((m) => ({ default: m.TestingPage })),
);
const HistoryPage = lazy(() =>
  import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const CodingPage = lazy(() => import('./pages/CodingPage').then((m) => ({ default: m.CodingPage })));
const BuilderStudioPage = lazy(() =>
  import('./pages/BuilderStudioPage').then((m) => ({ default: m.BuilderStudioPage })),
);
const DecisionValidatorPage = lazy(() =>
  import('./pages/DecisionValidatorPage').then((m) => ({ default: m.DecisionValidatorPage })),
);
const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const NewTaskPage = lazy(() =>
  import('./pages/TasksPage').then((m) => ({ default: m.NewTaskPage })),
);
const TaskDetailPage = lazy(() =>
  import('./pages/TaskDetailPage').then((m) => ({ default: m.TaskDetailPage })),
);
const TodayPage = lazy(() => import('./pages/TodayPage').then((m) => ({ default: m.TodayPage })));

function BuilderArea() {
  const { user } = useAuth();
  return user?.role === 'candidate' ? <Navigate to="/tasks" replace /> : <Outlet />;
}

export default function App() {
  return (
    <ThemeProvider>
    <HashRouter>
      <AuthProvider>
        <Suspense
          fallback={
            <p role="status" className="p-6 text-surface-300">
              Loading workspace…
            </p>
          }
        >
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="/tasks" element={<TasksPage />} />
              <Route path="/tasks/new" element={<NewTaskPage />} />
              <Route path="/tasks/:id" element={<TaskDetailPage />} />
              <Route element={<BuilderArea />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/today" element={<TodayPage />} />
                <Route path="/projects" element={<ProjectsPage />} />
                <Route path="/projects/new" element={<NewProjectPage />} />
                <Route path="/workspace" element={<WorkspacePage />} />
                <Route path="/editor" element={<EditorPage />} />
                <Route path="/preview" element={<PreviewPage />} />
                <Route path="/sandbox" element={<SandboxPage />} />
                <Route path="/testing" element={<TestingPage />} />
                <Route path="/history" element={<HistoryPage />} />
                <Route path="/coding" element={<CodingPage />} />
                <Route path="/studio" element={<BuilderStudioPage />} />
                <Route path="/developer-tools/decision-validator" element={<DecisionValidatorPage />} />
              </Route>
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
      </AuthProvider>
    </HashRouter>
    </ThemeProvider>
  );
}
