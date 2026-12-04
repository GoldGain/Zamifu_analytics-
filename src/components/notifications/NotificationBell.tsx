import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { Bell, BellRing, Check, CheckCheck, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useAuth } from '@/contexts/AuthContext';
import { supabaseUntyped } from '@/lib/supabase/client';
import { enableDevicePush, reconcileDevicePush, removeDevicePush, withTimeout } from '@/hooks/usePWA';

type NotificationSource = 'notifications' | 'targeted_notifications';
type NotificationItem = {
  id: string;
  user_id?: string;
  target_user_id?: string;
  source: NotificationSource;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  read_at: string | null;
  action_url: string | null;
  created_at: string;
};
type InboxSource = { source: NotificationSource; items: NotificationItem[] | null; unread: number | null; errors: string[] };
const sources: NotificationSource[] = ['notifications', 'targeted_notifications'];
const ownerColumn = (source: NotificationSource) => source === 'notifications' ? 'user_id' : 'target_user_id';
const errorMessage = (error: unknown) => error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error || 'Unknown error');
const emptyInbox = (): InboxSource[] => sources.map((source) => ({ source, items: [], unread: null, errors: [] }));

// Helpers stay in this file to keep the repair scoped and directly regression-testable.
// eslint-disable-next-line react-refresh/only-export-components
export async function loadNotificationInbox(client: SupabaseClient, userId: string): Promise<InboxSource[]> {
  // A failed table (or unread count) must not hide another healthy result.
  return Promise.all(sources.map(async (source) => {
    const owner = ownerColumn(source);
    const [list, count] = await Promise.allSettled([
      withTimeout(Promise.resolve().then(() => client.from(source).select(`id, ${owner}, title, message, type, is_read, read_at, action_url, created_at`).eq(owner, userId).order('created_at', { ascending: false }).limit(30)), 'Inbox loading timed out.'),
      withTimeout(Promise.resolve().then(() => client.from(source).select('id', { count: 'exact', head: true }).eq(owner, userId).eq('is_read', false)), 'Unread count loading timed out.'),
    ]);
    const listError = list.status === 'rejected' ? list.reason : list.value.error;
    const countError = count.status === 'rejected' ? count.reason : count.value.error;
    return {
      source,
      items: listError || list.status !== 'fulfilled' ? null : (list.value.data || []).map((row) => ({ ...row, source })) as NotificationItem[],
      unread: countError || count.status !== 'fulfilled' ? null : count.value.count ?? 0,
      errors: [listError && `${source}: ${errorMessage(listError)}`, countError && `${source} unread count: ${errorMessage(countError)}`].filter(Boolean) as string[],
    };
  }));
}

// eslint-disable-next-line react-refresh/only-export-components
export function mergeNotificationInbox(previous: InboxSource[], next: InboxSource[]): InboxSource[] {
  return next.map((result) => {
    const old = previous.find((row) => row.source === result.source);
    return { ...result, items: result.items ?? old?.items ?? [], unread: result.unread ?? old?.unread ?? null };
  });
}

// eslint-disable-next-line react-refresh/only-export-components
export async function persistNotificationRead(client: SupabaseClient, userId: string, source: NotificationSource, id?: string): Promise<string[]> {
  let query = client.from(source).update({ is_read: true, read_at: new Date().toISOString() }).eq(ownerColumn(source), userId);
  query = id ? query.eq('id', id) : query.eq('is_read', false);
  const { data, error } = await withTimeout(query.select('id'), 'Saving the read status timed out.');
  if (error) throw new Error(errorMessage(error));
  if (!Array.isArray(data) || (id && !data.some((row) => row.id === id))) {
    throw new Error('The server did not confirm updating this notification. Refresh and try again.');
  }
  return data.map((row) => row.id);
}

export default function NotificationBell() {
  const { user } = useAuth();
  if (!user || user.role === 'reseller_super_admin') return null;
  // Remount before paint on every account change, even outside DashboardLayout.
  return <NotificationInbox key={user.id} userId={user.id} />;
}

function NotificationInbox({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [inbox, setInbox] = useState<InboxSource[]>(emptyInbox);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [readBusy, setReadBusy] = useState(false);
  const [pushActive, setPushActive] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window ? Notification.permission : 'unsupported',
  );
  const alive = useRef(true);
  const request = useRef(0);
  const pushRequest = useRef(0);
  const pushInFlight = useRef(false);
  const readInFlight = useRef(false);
  const items = inbox.flatMap((result) => result.items || []).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 30);
  const unread = inbox.reduce((total, result) => total + (result.unread || 0), 0);
  const loadErrors = inbox.flatMap((result) => result.errors);
  const incomplete = !loaded || loadErrors.length > 0 || inbox.some((result) => result.unread === null);

  useEffect(() => {
    alive.current = true;
    pushInFlight.current = false;
    readInFlight.current = false;
    return () => { alive.current = false; request.current += 1; pushRequest.current += 1; };
  }, []);

  const refresh = useCallback(async () => {
    if (!alive.current) return;
    const current = ++request.current;
    setLoading(true);
    const results = await loadNotificationInbox(supabaseUntyped, userId);
    if (!alive.current || current !== request.current) return;
    setInbox((previous) => mergeNotificationInbox(previous, results));
    setLoaded(true);
    setLoading(false);
  }, [userId]);

  const reconcilePush = useCallback(async () => {
    if (!alive.current || pushInFlight.current) return;
    const current = ++pushRequest.current;
    const isCurrent = () => alive.current && current === pushRequest.current;
    pushInFlight.current = true;
    setPushBusy(true);
    setPushActive(false);
    const result = await reconcileDevicePush(userId, supabaseUntyped, { isCurrent });
    if (!isCurrent()) return;
    pushInFlight.current = false;
    setPushBusy(false);
    setPushActive(result.ok && result.active);
    setPushError(result.error || result.warning || null);
    setPushPermission('Notification' in window ? Notification.permission : 'unsupported');
  }, [userId]);

  useEffect(() => {
    void refresh();
    void reconcilePush();
    // Realtime is only an optimization; these tables may not be published.
    const channel = supabaseUntyped.channel(`notification-inbox:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => void refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'targeted_notifications', filter: `target_user_id=eq.${userId}` }, () => void refresh())
      .subscribe();
    const timer = window.setInterval(() => void refresh(), 45000);
    const foreground = () => { if (!document.hidden) { void refresh(); void reconcilePush(); } };
    const workerMessage = (event: MessageEvent) => { if (event.data?.type === 'NOTIFICATION_RECEIVED') void refresh(); };
    window.addEventListener('focus', foreground);
    document.addEventListener('visibilitychange', foreground);
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', workerMessage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', foreground);
      document.removeEventListener('visibilitychange', foreground);
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('message', workerMessage);
      void supabaseUntyped.removeChannel(channel);
    };
  }, [userId, refresh, reconcilePush]);

  useEffect(() => {
    if (open) { void refresh(); void reconcilePush(); }
  }, [open, refresh, reconcilePush]);

  const applyReadIds = (source: NotificationSource, ids: string[]) => {
    const confirmed = new Set(ids);
    setInbox((current) => current.map((result) => result.source !== source ? result : {
      ...result,
      items: (result.items || []).map((row) => confirmed.has(row.id) ? { ...row, is_read: true, read_at: row.read_at || new Date().toISOString() } : row),
    }));
  };

  const markOneRead = async (item: NotificationItem) => {
    if (readInFlight.current) return;
    if (!item.is_read) {
      readInFlight.current = true;
      setReadBusy(true);
      request.current += 1;
      try {
        const ids = await persistNotificationRead(supabaseUntyped, userId, item.source, item.id);
        if (!alive.current) return;
        applyReadIds(item.source, ids);
      } catch (error) {
        if (alive.current) { toast.error(`Could not update this notification: ${errorMessage(error)}`); await refresh(); }
        return;
      } finally {
        readInFlight.current = false;
        if (alive.current) setReadBusy(false);
      }
      await refresh();
    }
    if (!alive.current) return;
    setOpen(false);
    if (item.action_url?.startsWith('/') && !item.action_url.startsWith('//')) navigate(item.action_url);
  };

  const markAllRead = async () => {
    if (readInFlight.current) return;
    readInFlight.current = true;
    setReadBusy(true);
    request.current += 1;
    const results = await Promise.allSettled(sources.map((source) => persistNotificationRead(supabaseUntyped, userId, source)));
    if (!alive.current) return;
    const failures: string[] = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') applyReadIds(sources[index], result.value);
      else failures.push(`${sources[index]}: ${errorMessage(result.reason)}`);
    });
    if (failures.length) toast.error(`Some notifications could not be marked read. ${failures.join(' ')}`);
    await refresh();
    readInFlight.current = false;
    if (alive.current) setReadBusy(false);
  };

  const enablePush = async () => {
    if (pushInFlight.current) return;
    pushInFlight.current = true;
    const current = ++pushRequest.current;
    const isCurrent = () => alive.current && current === pushRequest.current;
    setPushBusy(true);
    // This call reaches requestPermission synchronously during the user click.
    const result = await enableDevicePush(userId, supabaseUntyped, { isCurrent });
    if (!isCurrent()) return;
    pushInFlight.current = false;
    setPushBusy(false);
    setPushActive(result.ok && result.active);
    setPushError(result.error || result.warning || null);
    setPushPermission('Notification' in window ? Notification.permission : 'unsupported');
    if (result.ok && result.active) toast.success('Push notifications enabled on this device.');
    else toast.error(result.error || 'Could not enable phone notifications.');
  };

  const disablePush = async () => {
    if (pushInFlight.current) return;
    pushInFlight.current = true;
    const current = ++pushRequest.current;
    const isCurrent = () => alive.current && current === pushRequest.current;
    setPushBusy(true);
    const result = await removeDevicePush(userId, supabaseUntyped, { isCurrent });
    if (!isCurrent()) return;
    pushInFlight.current = false;
    setPushBusy(false);
    // Failure is not proof that the device is active (or that cleanup succeeded).
    setPushActive(false);
    setPushError(result.error);
    if (result.ok) toast.success('Push notifications disabled on this device.');
    else toast.error(result.error || 'Could not remove this device subscription.');
  };

  const showPortalPrompt = !pushActive && pushPermission !== 'unsupported';

  return (
    <div className="relative z-[60] flex items-center gap-1">
      {showPortalPrompt && <button type="button" onClick={() => void enablePush()} disabled={pushBusy} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-blue-700 px-2.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-800 disabled:opacity-60 sm:px-3 sm:text-sm" aria-label="Enable phone notifications">{pushBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}<span className="max-w-[7.5rem] leading-tight">{pushBusy ? 'Checking…' : 'Enable alerts'}</span></button>}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        aria-label={incomplete ? `Notifications, inbox may be incomplete${unread ? `, at least ${unread} unread` : ''}` : unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-5 text-white shadow" aria-label={`${incomplete ? 'At least ' : ''}${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
        {loadErrors.length > 0 && <span className="absolute -left-0.5 -top-0.5 rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white" aria-label="Inbox loading error">!</span>}
      </button>

      {open && createPortal(
        <div className="fixed inset-x-2 bottom-2 top-14 z-[100] flex max-h-[calc(100dvh-4rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-16 sm:max-h-[calc(100dvh-5rem)] sm:w-[min(28rem,calc(100vw-2rem))]">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div><h2 className="font-semibold text-slate-900">Notifications</h2><p className="text-xs text-slate-500">{incomplete ? 'Unread count may be incomplete' : `${unread} unread`}</p></div>
            <div className="flex items-center gap-2">
              {(unread > 0 || items.some((item) => !item.is_read)) && <button type="button" onClick={() => void markAllRead()} disabled={readBusy} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"><CheckCheck size={14} /> Mark all read</button>}
              <button type="button" onClick={() => void refresh()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Refresh notifications"><LoaderCircle className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
            </div>
          </div>
          {loadErrors.length > 0 && <div role="alert" className="border-b border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-900"><p className="font-semibold">Some notifications could not be refreshed. Available messages are shown; older messages or counts may be stale.</p><p className="mt-1 break-words">{loadErrors.join(' ')}</p></div>}
          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain" aria-busy={loading}>
            {items.length === 0 ? (
              <div className="px-5 py-9 text-center"><BellRing className="mx-auto mb-2 h-7 w-7 text-slate-300" /><p className="text-sm font-medium text-slate-700">{loading || !loaded ? 'Loading notifications…' : loadErrors.length ? 'Inbox could not be fully loaded' : 'You’re all caught up'}</p><p className="mt-1 text-xs text-slate-500">{loadErrors.length ? 'Tap refresh to try again. This does not mean there are no messages.' : 'New messages for you will appear here.'}</p></div>
            ) : items.map((item) => (
              <button key={`${item.source}:${item.id}`} type="button" onClick={() => void markOneRead(item)} disabled={readBusy} className={`block w-full whitespace-normal border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 disabled:opacity-60 ${item.is_read ? 'bg-white' : 'bg-blue-50/60'}`}>
                <span className="flex items-start gap-2">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.is_read ? 'bg-slate-300' : 'bg-red-600'}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2"><span className="min-w-0 whitespace-normal break-words text-sm font-semibold leading-5 text-slate-900 [overflow-wrap:anywhere]">{item.title}</span>{item.is_read && <Check size={14} className="mt-0.5 shrink-0 text-slate-400" />}</span>
                    <span className="mt-1 block whitespace-pre-wrap break-words text-sm leading-5 text-slate-600 [overflow-wrap:anywhere]">{item.message}</span>
                    <span className="mt-2 block text-[11px] text-slate-400">{item.created_at ? new Date(item.created_at).toLocaleString() : ''}{item.is_read ? ' · Read' : ' · New'}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
          <div className="border-t border-slate-100 bg-slate-50 px-4 py-3">
            {pushActive ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-emerald-800">Phone notifications are enabled on this device.</p>
                <button type="button" onClick={() => void disablePush()} disabled={pushBusy} className="text-xs font-medium text-slate-600 underline underline-offset-2 disabled:opacity-50">{pushBusy ? 'Updating…' : 'Remove device subscription'}</button>
              </div>
            ) : (
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-3">
                <p className="text-sm font-semibold text-slate-900">Get new messages on your phone</p>
                <p className="mt-1 text-xs leading-5 text-slate-600">Allow notifications on this device to see important school updates even when the app is closed.</p>
                <button type="button" onClick={() => void enablePush()} disabled={pushBusy} className="mt-3 inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{pushBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}{pushBusy ? 'Checking…' : 'Enable phone notifications'}</button>
                {pushError && <button type="button" onClick={() => void disablePush()} disabled={pushBusy} className="ml-3 mt-3 text-xs font-medium text-slate-600 underline underline-offset-2 disabled:opacity-50">Remove device subscription</button>}
              </div>
            )}
            {pushError && <p role="alert" className="mt-2 break-words text-xs text-amber-800">{pushError}</p>}
            <p className="mt-2 text-[11px] text-slate-500">Your device receives only messages sent to your account. Permission is requested after you tap the button.</p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
