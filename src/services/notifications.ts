import { apiRequest } from './api';
import { parseServerTime } from '../components/coding/activity';
import type {
  AppNotification,
  NotificationPreferences,
  UnreadCount,
} from '../types/notifications';

/** How often the top bar refreshes the unread count (it also refreshes on window focus). */
export const UNREAD_POLL_MS = 30000;
/** Notifications shown in the top-bar list. The server allows at most 100 per request. */
export const NOTIFICATION_LIST_LIMIT = 20;

export const notificationsApi = {
  /** The caller's own notifications, newest first. `unread` lists only unread ones. */
  list: ({ unread = false, limit = NOTIFICATION_LIST_LIMIT }: { unread?: boolean; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (unread) params.set('unread', 'true');
    params.set('limit', String(Math.min(Math.max(Math.trunc(limit) || 1, 1), 100)));
    return apiRequest<AppNotification[]>(`/notifications?${params}`);
  },
  unreadCount: () => apiRequest<UnreadCount>('/notifications/unread-count'),
  markRead: (id: string) =>
    apiRequest<unknown>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
  markAllRead: () => apiRequest<unknown>('/notifications/read-all', { method: 'POST' }),
  preferences: () => apiRequest<NotificationPreferences>('/notifications/preferences'),
  /** Only the account's own email choice; the delivery mode is set by the operator. */
  updatePreferences: (emailNotifications: boolean) =>
    apiRequest<NotificationPreferences>('/notifications/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ email_notifications: emailNotifications }),
    }),
};

const KIND_LABELS: Record<string, string> = {
  task_assigned: 'Task assigned',
  mentor_assigned: 'Mentor assigned',
  plan_review_requested: 'Plan review requested',
  plan_reviewed: 'Plan reviewed',
  coding_review_requested: 'Coding review requested',
  coding_reviewed: 'Coding run reviewed',
  studio_supervisor_named: 'Agent supervisor named',
  studio_approval_needed: 'Agent approval needed',
  spec_review_requested: 'Spec review requested',
};

/** A short readable name for a notification kind (unknown kinds are shown humanised). */
export const notificationKindLabel = (kind: string) =>
  KIND_LABELS[kind] ?? (kind.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) || 'Notification');

/** A count from the server as a whole number of at least 0. */
export const unreadCountOf = (value: unknown) => {
  const count = Math.trunc(Number((value as UnreadCount | null)?.count));
  return Number.isFinite(count) && count > 0 ? count : 0;
};

/** The badge text: the count, with large counts capped. */
export const badgeText = (count: number) => (count > 99 ? '99+' : String(count));

const APP_LINK = /^\/(?![/\\])[^\s\\]*$/;

/**
 * The notification's in-app path when it is a plain relative path (such as /tasks/<id>);
 * anything else (absolute or protocol-relative URLs, schemes, backslashes) is not followed.
 */
export function safeAppLink(link: string | null | undefined): string | null {
  if (typeof link !== 'string') return null;
  const value = link.trim();
  return value.length <= 300 && APP_LINK.test(value) ? value : null;
}

/**
 * Where opening a notification goes: its safe in-app link; a Builder Studio notification about
 * an agent opens that agent. Null when the link is missing or unsafe (the item is then only
 * marked read).
 */
export function notificationLink(
  item: Pick<AppNotification, 'link' | 'ref_type' | 'ref_id'>,
): string | null {
  const link = safeAppLink(item.link);
  if (link === '/studio' && item.ref_type === 'agent' && item.ref_id)
    return `/studio?agent=${encodeURIComponent(item.ref_id)}`;
  return link;
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", then the local date. Server times are UTC. */
export function relativeTime(value: string, now = Date.now()): string {
  const at = parseServerTime(value);
  if (Number.isNaN(at)) return value;
  const seconds = Math.round((now - at) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(at).toLocaleDateString();
}

/** The local date and time of a server timestamp (for a tooltip), or the raw value. */
export function absoluteTime(value: string): string {
  const at = parseServerTime(value);
  return Number.isNaN(at) ? value : new Date(at).toLocaleString();
}

/** The list after marking one notification (or all, with `id` null) read at `at`. */
export function markedRead(items: AppNotification[], id: string | null, at: string): AppNotification[] {
  return items.map((item) => (item.read_at || (id !== null && item.id !== id) ? item : { ...item, read_at: at }));
}

interface FocusTarget {
  addEventListener(type: 'focus', listener: () => void): void;
  removeEventListener(type: 'focus', listener: () => void): void;
}

/**
 * Refreshes the unread count now, every `intervalMs` while the page is visible, and whenever
 * the window regains focus. Returns a function that stops polling.
 */
export function startUnreadPolling({
  refresh,
  intervalMs = UNREAD_POLL_MS,
  target = typeof window !== 'undefined' ? window : undefined,
  isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
}: {
  refresh: () => unknown;
  intervalMs?: number;
  target?: FocusTarget;
  isHidden?: () => boolean;
}): () => void {
  void refresh();
  const timer = setInterval(() => {
    if (!isHidden()) void refresh();
  }, intervalMs);
  const onFocus = () => void refresh();
  target?.addEventListener('focus', onFocus);
  return () => {
    clearInterval(timer);
    target?.removeEventListener('focus', onFocus);
  };
}
