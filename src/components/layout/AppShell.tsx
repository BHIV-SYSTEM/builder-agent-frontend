import React, { useEffect, useRef, useState } from 'react';
import { useLocation, Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopNav } from './TopNav';
import { useHealth } from '../../hooks/useHealth';
import { CommandPalette } from '../commands/CommandPalette';

interface AppShellProps {
  children?: React.ReactNode;
}

/** The top-bar title: the same name the sidebar link uses, so people learn one name per place. */
export function pageTitleFor(pathname: string): string {
  if (pathname.startsWith('/tasks')) return 'Task Workspace';
  switch (pathname) {
    case '/':
      return 'Dashboard';
    case '/today':
      return 'Today';
    case '/projects':
      return 'Projects';
    case '/projects/new':
      return 'New project';
    case '/workspace':
      return 'Builder Workspace';
    case '/editor':
      return 'Code Editor';
    case '/preview':
      return 'Preview';
    case '/sandbox':
      return 'Sandbox';
    case '/testing':
      return 'Testing';
    case '/history':
      return 'History';
    case '/coding':
      return 'Coding Runtime';
    case '/studio':
      return 'Builder Studio';
    case '/developer-tools/decision-validator':
      return 'Decision Validator';
    case '/settings':
      return 'Settings';
    default:
      return 'BHIV Builder';
  }
}

/**
 * The signed-in frame: sidebar, top bar and the page. The top bar's title is the page's only
 * h1; pages start their own headings at h2. One /health poll feeds the top bar and the sidebar.
 */
export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);
  const { health, loading, error } = useHealth();
  const location = useLocation();
  const menuButton = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  // When the phone drawer closes, focus returns to the button that opened it.
  useEffect(() => {
    if (wasOpen.current && !mobileOpen) menuButton.current?.focus();
    wasOpen.current = mobileOpen;
  }, [mobileOpen]);

  return (
    <div className="min-h-screen bg-surface-950 text-slate-100 flex flex-col font-sans antialiased selection:bg-brand-500 selection:text-on-accent">
      {/* Keyboard users skip the navigation. A button, not a #link: the app uses a hash router. */}
      <button
        type="button"
        onClick={() => main.current?.focus()}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-surface-900 focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </button>

      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed(!collapsed)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        health={health}
        healthLoading={loading}
        healthError={error}
      />

      {/* Main wrapper offset by sidebar width */}
      <div className={`flex-1 min-w-0 w-full flex flex-col transition-[padding] duration-150 ease-out ${collapsed ? 'lg:pl-16' : 'lg:pl-64'}`}>
        <TopNav
          pageTitle={pageTitleFor(location.pathname)}
          health={health}
          healthLoading={loading}
          healthError={error}
          onOpenMobileSidebar={() => setMobileOpen(true)}
          menuButtonRef={menuButton}
        />

        {/* The window scrolls the page. overflow-x: clip (not auto) keeps main from becoming a scroll
            container, so sticky parts of a page (the task route, the Save plan bar) stick to the viewport. */}
        <main ref={main} tabIndex={-1} className="flex-1 min-w-0 p-4 lg:p-6 overflow-x-clip focus:outline-none">
          {children || <Outlet />}
        </main>
      </div>
      {/* One command palette for the app: closed (and rendered as nothing) until opened. */}
      <CommandPalette />
    </div>
  );
};
