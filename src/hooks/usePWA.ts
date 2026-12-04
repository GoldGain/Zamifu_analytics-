import { useState, useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let updateReloadPromptActive = false;

export function usePWA() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches,
  );
  const [isInstallable, setIsInstallable] = useState(false);

  useEffect(() => {
    let registration: ServiceWorkerRegistration | null = null;
    const controllerAtLoad = 'serviceWorker' in navigator ? navigator.serviceWorker.controller : null;
    const handleControllerChange = () => {
      const currentController = navigator.serviceWorker.controller;
      if (!controllerAtLoad || !currentController || currentController === controllerAtLoad || updateReloadPromptActive) return;
      updateReloadPromptActive = true;
      const reloadNow = window.confirm('A new Zamifu Analytics update is ready. Reload now to get the latest payroll and report-card fixes?');
      if (reloadNow) window.location.reload();
    };
    const checkForUpdates = () => {
      if (!document.hidden && registration) {
        void registration.update().catch((err) => console.warn('App update check failed:', err));
      }
    };

    // Register and explicitly check for updates when the app opens or returns to the foreground.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      withTimeout(navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }), 'Service worker registration timed out.')
        .then((reg) => {
          registration = reg;
          console.log('SW registered:', reg.scope);
          checkForUpdates();
        })
        .catch((err) => {
          console.warn('SW registration failed:', err);
      });
    }
    window.addEventListener('focus', checkForUpdates);
    document.addEventListener('visibilitychange', checkForUpdates);

    // Check if already installed
    const alreadyInstalled = window.matchMedia('(display-mode: standalone)').matches;

    // Listen for install prompt
    const handler = (e: Event) => {
      console.log('beforeinstallprompt event fired');
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
      setIsInstallable(true);
    };

    // Use capture phase to ensure we catch the event
    const beforeInstallOptions: AddEventListenerOptions = { capture: true };
    if (!alreadyInstalled) window.addEventListener('beforeinstallprompt', handler, beforeInstallOptions);

    // Listen for app installed
    const installedHandler = () => {
      console.log('App installed successfully');
      setIsInstalled(true);
      setIsInstallable(false);
      setInstallPrompt(null);
    };
    window.addEventListener('appinstalled', installedHandler);

    return () => {
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      window.removeEventListener('focus', checkForUpdates);
      document.removeEventListener('visibilitychange', checkForUpdates);
      window.removeEventListener('beforeinstallprompt', handler, beforeInstallOptions);
      window.removeEventListener('appinstalled', installedHandler);
    };
  }, []);

  const install = async () => {
    if (!installPrompt) {
      console.warn('Install prompt not available');
      return false;
    }
    try {
      await installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      console.log('User choice:', outcome);
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setIsInstallable(false);
        setInstallPrompt(null);
        return true;
      }
      return false;
    } catch (err) {
      console.error('Install error:', err);
      return false;
    }
  };

  return { isInstallable, isInstalled, install };
}

// Push notification helpers
export type PushResult = { ok: boolean; active: boolean; error: string | null; warning?: string | null };
type PushOptions = { isCurrent?: () => boolean };
type PushClient = Pick<SupabaseClient, 'auth' | 'functions'>;
type PushResponse = { ok: boolean; configured?: boolean; public_key?: string | null; key_source?: 'environment' | 'database' | null; warning?: string | null; subscription_saved?: boolean; error?: string };
let pushOperation: Promise<unknown> = Promise.resolve();
let cleanupPending = 0;

export function withTimeout<T>(promise: PromiseLike<T>, message: string, milliseconds = 12000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), milliseconds);
    Promise.resolve(promise).then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function pushSupported() {
  return typeof navigator !== 'undefined' && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function pushFailure(error: unknown): PushResult {
  return { ok: false, active: false, error: error instanceof Error ? error.message : String(error) };
}

// Serialize device changes so a late request cannot rebind a device after sign-out cleanup.
function queuePush(task: () => Promise<PushResult>): Promise<PushResult> {
  const result = pushOperation.then(task).catch(pushFailure);
  pushOperation = result;
  return result;
}

async function assertPushUser(userId: string, client: PushClient, options: PushOptions) {
  if (!userId || options.isCurrent?.() === false) throw new Error('Your account changed. Please try again.');
  const { data, error } = await withTimeout(client.auth.getSession(), 'Checking your session timed out.');
  if (error || data?.session?.user?.id !== userId || options.isCurrent?.() === false) {
    throw new Error('Your account changed or your session expired. Please sign in again.');
  }
}

export async function getPushRegistration(): Promise<ServiceWorkerRegistration> {
  const registration = await withTimeout(navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }), 'Service worker registration timed out. Reload the app and try again.');
  if (registration.active) return registration;
  const ready = await withTimeout(navigator.serviceWorker.ready, 'The service worker is not ready. Reload the app and try again.');
  if (ready.scope !== registration.scope) throw new Error('The app service worker has the wrong scope. Reload and try again.');
  return ready;
}

async function invokePush(client: PushClient, body: Record<string, unknown>) {
  const { data, error } = await withTimeout(client.functions.invoke<PushResponse>('notification-center', { body }), 'The notification server did not respond. Try again.');
  if (error || data?.ok !== true) throw new Error(data?.error || error?.message || 'The notification server could not complete this request.');
  return data;
}

export function subscriptionKeyMatches(subscription: PushSubscription, key: Uint8Array<ArrayBuffer>): boolean {
  const existing = subscription.options?.applicationServerKey;
  if (!existing) return false;
  const bytes = new Uint8Array(existing);
  return bytes.length === key.length && bytes.every((value, index) => value === key[index]);
}

async function saveDevicePush(userId: string, client: PushClient, explicit: boolean, options: PushOptions): Promise<PushResult> {
  if (cleanupPending) throw new Error('Device notification cleanup is in progress. Please try again.');
  await assertPushUser(userId, client, options);
  const config = await invokePush(client, { action: 'push_config' });
  if (!config.configured || typeof config.public_key !== 'string' || !config.public_key) {
    throw new Error(config.warning || 'Phone notifications are not configured on the server. Contact your school administrator.');
  }
  const key = urlBase64ToUint8Array(config.public_key);
  if (key.length !== 65 || key[0] !== 4) throw new Error('The notification server returned an invalid public key.');
  const registration = await getPushRegistration();
  let subscription = await withTimeout(registration.pushManager.getSubscription(), 'Checking this device subscription timed out.');
  await assertPushUser(userId, client, options);
  if (subscription && !subscriptionKeyMatches(subscription, key)) {
    if (!explicit) throw new Error('This device uses an older notification key. Tap Enable alerts to reconnect it.');
    if (!await withTimeout(subscription.unsubscribe(), 'Removing the old device subscription timed out.')) {
      throw new Error('Could not remove the old device subscription. Please try again.');
    }
    subscription = null;
  }
  // Automatic reconciliation never prompts or turns a deliberately disabled device back on.
  if (!subscription && !explicit) return { ok: true, active: false, error: null, warning: config.warning };
  if (!subscription) {
    await assertPushUser(userId, client, options);
    subscription = await withTimeout(registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), 'Creating this device subscription timed out.');
  }
  await assertPushUser(userId, client, options);
  const saved = await invokePush(client, { action: 'subscribe', subscription: subscription.toJSON() });
  if (saved.subscription_saved !== true) throw new Error('The notification server did not confirm saving this device. Please try again.');
  await assertPushUser(userId, client, options);
  return { ok: true, active: true, error: null, warning: config.warning };
}

export async function enableDevicePush(userId: string, client: PushClient, options: PushOptions = {}): Promise<PushResult> {
  if (!userId || !pushSupported()) return pushFailure(new Error('This browser does not support web push. On iPhone, install Zamifu to your Home Screen first.'));
  try {
    // Called synchronously from the click: do not await registration, config or auth first.
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked. Allow this site in browser settings, then try again.' : 'Notification permission was not granted. Tap Enable alerts to try again.');
    return await queuePush(() => saveDevicePush(userId, client, true, options));
  } catch (error) { return pushFailure(error); }
}

export async function reconcileDevicePush(userId: string, client: PushClient, options: PushOptions = {}): Promise<PushResult> {
  if (!pushSupported() || Notification.permission !== 'granted') return { ok: true, active: false, error: null };
  return queuePush(() => saveDevicePush(userId, client, false, options));
}

export async function removeDevicePush(userId: string, client: PushClient, options: PushOptions = {}): Promise<PushResult> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return { ok: true, active: false, error: null };
  cleanupPending += 1;
  try {
    return await queuePush(async () => {
      await assertPushUser(userId, client, options);
      // Cleanup should not install a worker just to sign out, or wait forever on ready.
      const registration = await withTimeout(navigator.serviceWorker.getRegistration('/'), 'Checking device cleanup timed out.');
      const subscription = registration && await withTimeout(registration.pushManager.getSubscription(), 'Checking this device subscription timed out.');
      if (!subscription) return { ok: true, active: false, error: null };
      await assertPushUser(userId, client, options);
      let serverError: string | null = null;
      try {
        await invokePush(client, { action: 'unsubscribe', endpoint: subscription.endpoint });
      } catch (error) {
        serverError = error instanceof Error ? error.message : String(error);
      }
      let browserError: string | null = null;
      try {
        if (!await withTimeout(subscription.unsubscribe(), 'Removing this device subscription timed out.')) {
          browserError = 'The browser did not remove the device subscription.';
        }
      } catch (error) {
        browserError = error instanceof Error ? error.message : String(error);
      }
      return { ok: !browserError, active: false, error: browserError || serverError };
    });
  } finally { cleanupPending -= 1; }
}

// Preserve the boolean contract used by the existing school settings screen.
export async function subscribeToPush(userId: string, client: PushClient): Promise<boolean> {
  const result = await enableDevicePush(userId, client);
  if (result.error) console.warn('Push subscription failed:', result.error);
  return result.ok && result.active;
}

export async function unsubscribeFromPush(userId: string, client: PushClient): Promise<boolean> {
  const result = await removeDevicePush(userId, client);
  if (result.error) console.warn('Push unsubscribe failed:', result.error);
  return result.ok;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
