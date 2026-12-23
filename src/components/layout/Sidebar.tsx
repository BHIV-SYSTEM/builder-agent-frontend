import React, { useEffect, useId, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import type { HealthData } from '../../types';
import { getApprovalPolicyStatus } from '../../utils/aiWorkflow';
import {
  LayoutDashboard,
  CalendarCheck,
  FolderGit2,
  MessagesSquare,
  SquareTerminal,
  FileCode2,
  Eye,
  Shield,
  CheckSquare,
  History,
  Settings,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  ClipboardList,
  Bot,
  ListChecks,
  X,
  type LucideIcon,
} from 'lucide-react';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  /**
   * The API's /health reading, as AppShell polls it for the top bar too (one poll for the
   * shell). The footer states the approval setting the server reports; without a reading it
   * says the setting is unknown instead of claiming enforcement.
   */
  health?: HealthData | null;
  healthLoading?: boolean;
  healthError?: string | null;
}

interface NavItem {
  name: string;
  to: string;
  icon: LucideIcon;
}

interface NavGroup {
  /** Plain sentence-case text between links; hidden for candidates and in the narrow rail. */
  label: string | null;
  items: NavItem[];
}

// DOM order is the delivery flow, then the tools and records, then Settings. The first eight
// links are pinned by tests (Task Workspace ... Code Editor); the Decision Validator (Developer
// Tools, builder accounts only) comes after them.
const GROUPS: NavGroup[] = [
  {
    label: 'Your work',
    items: [
      { name: 'Task Workspace', to: '/tasks', icon: ClipboardList },
      { name: 'Projects', to: '/projects', icon: FolderGit2 },
      { name: 'Builder Workspace', to: '/workspace', icon: MessagesSquare },
      { name: 'Coding Runtime', to: '/coding', icon: SquareTerminal },
      { name: 'Builder Studio', to: '/studio', icon: Bot },
    ],
  },
  {
    label: 'Tools and records',
    items: [
      { name: 'Dashboard', to: '/', icon: LayoutDashboard },
      { name: 'Today', to: '/today', icon: CalendarCheck },
      { name: 'Code Editor', to: '/editor', icon: FileCode2 },
      { name: 'Preview', to: '/preview', icon: Eye },
      { name: 'Sandbox', to: '/sandbox', icon: Shield },
      { name: 'Testing', to: '/testing', icon: CheckSquare },
      { name: 'History', to: '/history', icon: History },
      { name: 'Decision Validator', to: '/developer-tools/decision-validator', icon: ListChecks },
    ],
  },
  { label: null, items: [{ name: 'Settings', to: '/settings', icon: Settings }] },
];

/** Routes a candidate account sees; the API decides what they can do there. */
const CANDIDATE_ROUTES = ['/tasks', '/settings'];

/**
 * The approval line of the footer, from the server's own /health answer. "Approval Enforced"
 * is the server's setting, not a verified outcome, so it is never shown in success green.
 */
export function approvalFooter(health: HealthData | null | undefined, loading: boolean, error: string | null) {
  if (health === undefined) return { icon: ShieldQuestion, text: 'Not checked yet', tone: 'text-surface-400' };
  const status = getApprovalPolicyStatus(health, loading, error);
  switch (status.state) {
    case 'required':
      return { icon: ShieldCheck, text: 'Approval Enforced', tone: 'text-surface-400' };
    case 'optional':
      return { icon: ShieldAlert, text: 'Not enforced (server setting)', tone: 'text-amber-300' };
    case 'unavailable':
      return { icon: ShieldQuestion, text: 'Unknown: the API is unreachable', tone: 'text-surface-400' };
    default:
      return { icon: ShieldQuestion, text: 'Checking…', tone: 'text-surface-400' };
  }
}

const ACTIVE =
  'bg-surface-900 font-semibold text-white before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-current';
const INACTIVE = 'font-medium text-surface-300 hover:bg-surface-900 hover:text-white';

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  health,
  healthLoading = false,
  healthError = null,
}) => {
  const { user } = useAuth();
  const candidate = user?.role === 'candidate';
  const idBase = `nav-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onCloseMobile);
  closeRef.current = onCloseMobile;
  const groups = GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !candidate || CANDIDATE_ROUTES.includes(item.to)),
  })).filter((group) => group.items.length > 0);
  const approval = approvalFooter(health, healthLoading, healthError);
  const ApprovalIcon = approval.icon;

  // The phone drawer: focus moves into it when it opens, and Escape closes it.
  useEffect(() => {
    if (!mobileOpen) return;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  return (
    <>
      {/* Phone backdrop */}
      {mobileOpen && <div aria-hidden="true" className="fixed inset-0 bg-black/60 z-40 lg:hidden" onClick={onCloseMobile} />}

      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 flex flex-col bg-surface-950 border-r border-surface-800 transition-[transform,width] duration-150 ease-out
          ${collapsed ? 'w-16' : 'w-64'}
          ${mobileOpen ? 'translate-x-0 visible' : '-translate-x-full invisible lg:visible lg:translate-x-0'}
        `}
      >
        {/* Lockup. The narrow rail (64px) has room for the expand button only. */}
        <div className={`h-14 border-b border-surface-800 flex items-center gap-2 ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
          {!collapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-100 text-sm font-bold text-surface-950"
              >
                B
              </span>
              <span className="truncate text-base font-semibold text-white">BHIV Builder</span>
            </div>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden lg:flex p-1.5 rounded-md text-surface-400 hover:bg-surface-800 hover:text-white transition-colors"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight aria-hidden="true" className="w-4 h-4" /> : <ChevronLeft aria-hidden="true" className="w-4 h-4" />}
          </button>
          <button
            ref={closeButton}
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-md text-surface-400 hover:bg-surface-800 hover:text-white"
            title="Close menu"
            aria-label="Close menu"
          >
            <X aria-hidden="true" className="w-4 h-4" />
          </button>
        </div>

        <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-3">
          {groups.map((group, index) => {
            const showLabel = !!group.label && !candidate && !collapsed;
            const labelId = `${idBase}-${index}`;
            return (
              <div key={group.label ?? `group-${index}`} className={index > 0 ? 'mt-3' : ''}>
                {index > 0 && !showLabel && <div aria-hidden="true" className="mx-3 mb-3 border-t border-surface-800" />}
                {showLabel && (
                  <p id={labelId} className="px-3 pb-1.5 text-sm text-surface-400">
                    {group.label}
                  </p>
                )}
                <ul aria-labelledby={showLabel ? labelId : undefined} className="space-y-0.5">
                  {group.items.map((item) => (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.to === '/'}
                        onClick={onCloseMobile}
                        className={({ isActive }) =>
                          `relative flex items-center gap-3 rounded-md py-2 text-sm transition-colors ${isActive ? ACTIVE : INACTIVE} ${
                            collapsed ? 'justify-center px-2' : 'px-3'
                          }`
                        }
                        title={collapsed ? item.name : undefined}
                        aria-label={collapsed ? item.name : undefined}
                      >
                        <item.icon aria-hidden="true" className="w-4 h-4 shrink-0" />
                        {!collapsed && <span className="truncate">{item.name}</span>}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>

        {/* The approval setting the API reports (/health), never a static claim. */}
        <div className="p-3 border-t border-surface-800" title="As the API reports it in its health check">
          {!collapsed ? (
            <div className="flex items-start gap-2.5">
              <ApprovalIcon aria-hidden="true" className={`mt-0.5 w-4 h-4 shrink-0 ${approval.tone}`} />
              <div className="min-w-0">
                <p className="text-sm font-medium text-surface-200 truncate">Human approval</p>
                <p className={`text-sm ${approval.tone} truncate`}>{approval.text}</p>
              </div>
            </div>
          ) : (
            <div className="flex justify-center" title={`Human approval: ${approval.text}`}>
              <ApprovalIcon aria-hidden="true" className={`w-4 h-4 ${approval.tone}`} />
              <span className="sr-only">Human approval: {approval.text}</span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
