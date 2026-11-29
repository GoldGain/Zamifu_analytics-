import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { Bell, BellRing, Check, CheckCheck, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabaseUntyped } from '@/lib/supabase/client';
import { subscribeToPush, unsubscribeFromPush } from '@/hooks/usePWA';

type NotificationItem = {
  id: string;
  user_id?: string;
  target_user_id?: string;
  source: 'notifications' | 'targeted_notifications';
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  read_at: string | null;
  action_url: string | null;
  created_at: string;
};

export default function NotificationBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [pushActive, setPushActive] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window ? Notification.permission : 'unsupported',
  );

  const refresh = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    const [legacyList, targetedList, legacyCount, targetedCount] = await Promise.all([
      supabaseUntyped.from('notifications').select('id, user_id, title, message, type, is_read, read_at, action_url, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(30),
      supabaseUntyped.from('targeted_notifications').select('id, target_user_id, title, message, type, is_read, read_at, action_url, created_at').eq('target_user_id', user.id).order('created_at', { ascending: false }).limit(30),
      supabaseUntyped.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('is_read', false),
      supabaseUntyped.from('targeted_notifications').select('id', { count: 'exact', head: true }).eq('target_user_id', user.id).eq('is_read', false),
    ]);
    if (legacyList.error || targetedList.error || legacyCount.error || targetedCount.error) {
      console.warn('Notification inbox could not be refreshed:', legacyList.error || targetedList.error || legacyCount.error || targetedCount.error);
    } else {
      const rows = [
        ...(legacyList.data || []).map((row: any) => ({ ...row, source: 'notifications' as const })),
        ...(targetedList.data || []).map((row: any) => ({ ...row, source: 'targeted_notifications' as const })),
      ].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 30);
      setItems(rows as NotificationItem[]);
      setUnread((legacyCount.count || 0) + (targetedCount.count || 0));
    }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || user.role === 'reseller_super_admin') return;
    void refresh();
    const channel = supabaseUntyped.channel(`notification-inbox:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, () => void refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'targeted_notifications', filter: `target_user_id=eq.${user.id}` }, () => void refresh())
      .subscribe();
    const timer = window.setInterval(() => void refresh(), 45000);
    return () => {
      window.clearInterval(timer);
      void supabaseUntyped.removeChannel(channel);
    };
  }, [user?.id, user?.role, refresh]);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    let alive = true;
    void navigator.serviceWorker.ready.then(async (registration) => {
      const subscription = await registration.pushManager.getSubscription();
      if (alive) {
        setPushActive(Boolean(subscription));
        setPushPermission('Notification' in window ? Notification.permission : 'unsupported');
      }
    }).catch(() => { if (alive) setPushActive(false); });
    return () => { alive = false; };
  }, [user?.id]);

  if (!user || user.role === 'reseller_super_admin') return null;

  const markOneRead = async (item: NotificationItem) => {
    if (!item.is_read) {
      const table = item.source;
      const ownerColumn = item.source === 'notifications' ? 'user_id' : 'target_user_id';
      const { error } = await supabaseUntyped.from(table)
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq('id', item.id).eq(ownerColumn, user.id);
      if (error) {
        toast.error('Could not update this notification.');
        return;
      }
      setItems((current) => current.map((row) => row.source === item.source && row.id === item.id ? { ...row, is_read: true, read_at: new Date().toISOString() } : row));
      setUnread((count) => Math.max(0, count - 1));
    }
    setOpen(false);
    if (item.action_url?.startsWith('/') && !item.action_url.startsWith('//')) navigate(item.action_url);
  };

  const markAllRead = async () => {
    const now = new Date().toISOString();
    const [legacy, targeted] = await Promise.all([
      supabaseUntyped.from('notifications').update({ is_read: true, read_at: now }).eq('user_id', user.id).eq('is_read', false),
      supabaseUntyped.from('targeted_notifications').update({ is_read: true, read_at: now }).eq('target_user_id', user.id).eq('is_read', false),
    ]);
    const error = legacy.error || targeted.error;
    if (error) {
      toast.error('Could not mark notifications as read.');
      return;
    }
    setItems((current) => current.map((row) => ({ ...row, is_read: true, read_at: row.read_at || new Date().toISOString() })));
    setUnread(0);
  };

  const enablePush = async () => {
    if (pushPermission === 'denied') {
      toast.error('Notifications are blocked by your browser. Allow them for this site in browser settings, then return here.');
      return;
    }
    if (pushPermission === 'unsupported') {
      toast.error('This browser does not support web push notifications. Try a current browser and install Zamifu on iPhone.');
      return;
    }
    setPushBusy(true);
    const success = await subscribeToPush(user.id, supabaseUntyped);
    setPushBusy(false);
    setPushActive(success);
    setPushPermission('Notification' in window ? Notification.permission : 'unsupported');
    if (success) toast.success('Push notifications enabled on this device.');
    else toast.error('Could not enable push. Check browser permission, then try again. On iPhone, install Zamifu to your Home Screen first.');
  };

  const disablePush = async () => {
    setPushBusy(true);
    const success = await unsubscribeFromPush(user.id, supabaseUntyped);
    setPushBusy(false);
    setPushActive(!success);
    if (success) toast.success('Push notifications disabled on this device.');
    else toast.error('Could not remove this device subscription.');
  };

  const showPortalPrompt = !pushActive && pushPermission !== 'unsupported';

  return (
    <div className="relative z-[60] flex items-center gap-1">
      {showPortalPrompt && <button type="button" onClick={() => void enablePush()} disabled={pushBusy} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-blue-700 px-2.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-800 disabled:opacity-60 sm:px-3 sm:text-sm" aria-label="Enable phone notifications">{pushBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}<span className="max-w-[7.5rem] leading-tight">{pushBusy ? 'Enabling…' : 'Enable alerts'}</span></button>}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-5 text-white shadow" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
      </button>

      {open && createPortal(
        <div className="fixed inset-x-2 bottom-2 top-14 z-[100] flex max-h-[calc(100dvh-4rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-16 sm:max-h-[calc(100dvh-5rem)] sm:w-[min(28rem,calc(100vw-2rem))]">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div><h2 className="font-semibold text-slate-900">Notifications</h2><p className="text-xs text-slate-500">{unread} unread</p></div>
            <div className="flex items-center gap-2">
              {unread > 0 && <button type="button" onClick={() => void markAllRead()} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"><CheckCheck size={14} /> Mark all read</button>}
              <button type="button" onClick={() => void refresh()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Refresh notifications"><LoaderCircle className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
            {items.length === 0 ? (
              <div className="px-5 py-9 text-center"><BellRing className="mx-auto mb-2 h-7 w-7 text-slate-300" /><p className="text-sm font-medium text-slate-700">You’re all caught up</p><p className="mt-1 text-xs text-slate-500">New messages for you will appear here.</p></div>
            ) : items.map((item) => (
              <button key={item.id} type="button" onClick={() => void markOneRead(item)} className={`block w-full whitespace-normal border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 ${item.is_read ? 'bg-white' : 'bg-blue-50/60'}`}>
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
                <button type="button" onClick={() => void disablePush()} disabled={pushBusy} className="text-xs font-medium text-slate-600 underline underline-offset-2 disabled:opacity-50">{pushBusy ? 'Updating…' : 'Disable on this device'}</button>
              </div>
            ) : (
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-3">
                <p className="text-sm font-semibold text-slate-900">Get new messages on your phone</p>
                <p className="mt-1 text-xs leading-5 text-slate-600">Allow notifications on this device to see important school updates even when the app is closed.</p>
                <button type="button" onClick={() => void enablePush()} disabled={pushBusy} className="mt-3 inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{pushBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}{pushBusy ? 'Enabling…' : 'Enable phone notifications'}</button>
              </div>
            )}
            <p className="mt-2 text-[11px] text-slate-500">Your device receives only messages sent to your account. Permission is requested after you tap the button.</p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
