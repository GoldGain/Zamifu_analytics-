import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'notification-client-test-'));
after(() => rm(dir, { recursive: true, force: true }));
await build({
  entryPoints: { usePWA: 'src/hooks/usePWA.ts', NotificationBell: 'src/components/notifications/NotificationBell.tsx' },
  bundle: true, platform: 'node', format: 'esm', outdir: dir, outExtension: { '.js': '.mjs' },
  plugins: [{ name: 'notification-test-stubs', setup(builder) {
    builder.onResolve({ filter: /^@\/contexts\/AuthContext$/ }, () => ({ path: 'auth', namespace: 'test-stub' }));
    builder.onResolve({ filter: /^@\/lib\/supabase\/client$/ }, () => ({ path: 'client', namespace: 'test-stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'test-stub' }, ({ path }) => ({ contents: path === 'auth' ? 'export function useAuth() { return { user: null }; }' : 'export const supabaseUntyped = {};', loader: 'js' }));
  } }],
});
const push = await import(pathToFileURL(join(dir, 'usePWA.mjs')));
const inbox = await import(pathToFileURL(join(dir, 'NotificationBell.mjs')));

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
const keyBytes = Uint8Array.from({ length: 65 }, (_, index) => index === 0 ? 4 : index);
const publicKey = Buffer.from(keyBytes).toString('base64url');
function pushFixture(options = {}) {
  const events = [];
  let actor = options.actor || 'account-a';
  let subscription = null;
  function makeSubscription(key = keyBytes) {
    return {
      endpoint: 'https://push.example/device', options: { applicationServerKey: key.slice().buffer },
      toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'device-key', auth: 'device-auth' } }; },
      async unsubscribe() { events.push(['browser-unsubscribe']); if (options.browserUnsubscribe === false) return false; subscription = null; return true; },
    };
  }
  if (options.existing) subscription = makeSubscription(options.existingKey || keyBytes);
  const registration = {
    scope: 'https://school.example/', active: options.inactive ? null : {},
    pushManager: {
      async getSubscription() { events.push(['get-subscription']); return subscription; },
      async subscribe(settings) { events.push(['browser-subscribe', settings]); subscription = makeSubscription(settings.applicationServerKey); return subscription; },
    },
  };
  const worker = {
    async register(path, settings) { events.push(['register', path, settings]); return registration; },
    ready: options.ready || Promise.resolve(registration),
    async getRegistration(path) { events.push(['get-registration', path]); return options.noRegistration ? undefined : registration; },
  };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: worker } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { PushManager: function () {}, Notification: {}, atob: (value) => Buffer.from(value, 'base64').toString('binary') } });
  Object.defineProperty(globalThis, 'Notification', { configurable: true, value: {
    permission: options.permission || 'granted',
    requestPermission() { events.push(['permission']); return options.permissionPromise || Promise.resolve(options.permissionResult || 'granted'); },
  } });
  const client = {
    auth: { async getSession() { events.push(['session', actor]); return { data: { session: actor ? { user: { id: actor } } : null }, error: null }; } },
    functions: { async invoke(name, { body }) {
      events.push(['invoke', name, body, actor]);
      if (options.invoke) return options.invoke(body, actor);
      if (body.action === 'push_config') return { data: { ok: true, configured: options.configured !== false, public_key: options.publicKey ?? publicKey, warning: options.warning || null }, error: null };
      if (body.action === 'subscribe') return { data: { ok: options.subscribeOk !== false, subscription_saved: options.saved !== false }, error: null };
      return { data: { ok: options.unsubscribeOk !== false }, error: options.unsubscribeError ? { message: 'Server cleanup failed' } : null };
    } },
  };
  return { client, events, registration, get subscription() { return subscription; }, setActor(value) { actor = value; } };
}
const actions = (fixture) => fixture.events.filter((event) => event[0] === 'invoke').map((event) => event[2].action);

function inboxClient(responses) {
  const calls = [];
  return { calls, from(source) {
    let mode = 'list';
    const query = {
      select(columns, options) { calls.push([source, 'select', columns, options]); if (options?.head) mode = 'count'; return this; },
      update(values) { mode = 'update'; calls.push([source, 'update', values]); return this; },
      eq(column, value) { calls.push([source, 'eq', column, value]); return this; },
      order(column, settings) { calls.push([source, 'order', column, settings]); return this; },
      limit(value) { calls.push([source, 'limit', value]); return this; },
      then(resolve, reject) {
        const response = responses[source]?.[mode];
        return (response instanceof Error ? Promise.reject(response) : Promise.resolve(response || { data: [], count: 0, error: null })).then(resolve, reject);
      },
    };
    return query;
  } };
}
const row = (id) => ({ id, title: 'School message', message: 'Message', is_read: false, read_at: null, action_url: '/teacher', created_at: '2026-12-04T00:00:00Z' });

test('a failed legacy table still loads targeted notifications and count', async () => {
  const client = inboxClient({ notifications: { list: { error: { message: 'Legacy unavailable' } }, count: new Error('Legacy count unavailable') }, targeted_notifications: { list: { data: [row('targeted')], error: null }, count: { count: 7, error: null } } });
  const results = await inbox.loadNotificationInbox(client, 'account-a');
  assert.equal(results[0].items, null);
  assert.equal(results[0].unread, null);
  assert.equal(results[0].errors.length, 2);
  assert.equal(results[1].items[0].id, 'targeted');
  assert.equal(results[1].unread, 7);
  assert.deepEqual(results[1].errors, []);
  assert(client.calls.some((entry) => entry[0] === 'targeted_notifications' && entry[2] === 'target_user_id' && entry[3] === 'account-a'));
});

test('a failed targeted table does not discard healthy legacy results', async () => {
  const client = inboxClient({ notifications: { list: { data: [row('legacy')] }, count: { count: 2 } }, targeted_notifications: { list: new Error('Targeted failed'), count: { error: { message: 'Count failed' } } } });
  const results = await inbox.loadNotificationInbox(client, 'account-a');
  assert.equal(results[0].items[0].id, 'legacy');
  assert.equal(results[0].unread, 2);
  assert.equal(results[1].errors.length, 2);
});

test('count-only errors preserve fresh rows and do not claim a complete count', async () => {
  const client = inboxClient({ notifications: { list: { data: [row('fresh')] }, count: { error: { message: 'Count unavailable' } } } });
  const next = await inbox.loadNotificationInbox(client, 'account-a');
  const old = [{ source: 'notifications', items: [row('old')], unread: 6, errors: [] }, { source: 'targeted_notifications', items: [], unread: 0, errors: [] }];
  const merged = inbox.mergeNotificationInbox(old, next);
  assert.equal(merged[0].items[0].id, 'fresh');
  assert.equal(merged[0].unread, 6);
  assert.match(merged[0].errors[0], /Count unavailable/);
});

test('failed list results retain only their own stale rows and expose errors', async () => {
  const previous = [{ source: 'notifications', items: [row('old')], unread: 3, errors: [] }, { source: 'targeted_notifications', items: [row('old-target')], unread: 4, errors: [] }];
  const next = [{ source: 'notifications', items: null, unread: null, errors: ['Load failed'] }, { source: 'targeted_notifications', items: [row('fresh-target')], unread: 1, errors: [] }];
  const merged = inbox.mergeNotificationInbox(previous, next);
  assert.equal(merged[0].items[0].id, 'old');
  assert.equal(merged[1].items[0].id, 'fresh-target');
  assert.equal(merged[0].errors[0], 'Load failed');
});

test('mark-one requires a returned ID and always includes the authenticated owner filter', async () => {
  const client = inboxClient({ targeted_notifications: { update: { data: [{ id: 'one' }], error: null } } });
  assert.deepEqual(await inbox.persistNotificationRead(client, 'account-a', 'targeted_notifications', 'one'), ['one']);
  assert(client.calls.some((entry) => entry[1] === 'eq' && entry[2] === 'target_user_id' && entry[3] === 'account-a'));
  assert(client.calls.some((entry) => entry[1] === 'select' && entry[2] === 'id'));
  await assert.rejects(inbox.persistNotificationRead(inboxClient({}), 'account-a', 'notifications', 'missing'), /did not confirm/);
});

test('mark-all can retain verified partial successes while a second table fails', async () => {
  const client = inboxClient({ notifications: { update: { data: [{ id: 'saved' }], error: null } }, targeted_notifications: { update: { error: { message: 'Denied' } } } });
  const results = await Promise.allSettled(['notifications', 'targeted_notifications'].map((source) => inbox.persistNotificationRead(client, 'account-a', source)));
  assert.deepEqual(results[0].value, ['saved']);
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason.message, /Denied/);
});

test('explicit enable requests permission in the click before registration or any awaited work', async () => {
  const permission = deferred();
  const fixture = pushFixture({ permission: 'default', permissionPromise: permission.promise });
  const pending = push.enableDevicePush('account-a', fixture.client);
  assert.deepEqual(fixture.events, [['permission']]);
  permission.resolve('granted');
  const result = await pending;
  assert.equal(result.active, true);
  assert.deepEqual(fixture.events.find((event) => event[0] === 'register').slice(1), ['/sw.js', { scope: '/', updateViaCache: 'none' }]);
  assert.deepEqual(fixture.events.find((event) => event[0] === 'browser-subscribe')[1].applicationServerKey, keyBytes);
  assert.deepEqual(actions(fixture), ['push_config', 'subscribe']);
  assert(!fixture.events.find((event) => event[0] === 'invoke' && event[2].action === 'subscribe')[2].user_id);
});

test('server configuration is mandatory and warnings are actionable, with no hardcoded fallback', async () => {
  const fixture = pushFixture({ configured: false, warning: 'Private key is missing' });
  const result = await push.enableDevicePush('account-a', fixture.client);
  assert.equal(result.active, false);
  assert.match(result.error, /Private key is missing/);
  assert(!fixture.events.some((event) => event[0] === 'register'));
});

test('automatic restore rebinds the existing device to the current authenticated actor, without prompting', async () => {
  const fixture = pushFixture({ existing: true, actor: 'account-b' });
  const result = await push.reconcileDevicePush('account-b', fixture.client);
  assert.equal(result.active, true);
  assert.deepEqual(actions(fixture), ['push_config', 'subscribe']);
  assert.equal(fixture.events.find((event) => event[0] === 'invoke' && event[2].action === 'subscribe')[3], 'account-b');
  assert(!fixture.events.some((event) => event[0] === 'permission' || event[0] === 'browser-subscribe'));
});

test('automatic reconciliation never prompts when permission is not granted', async () => {
  const fixture = pushFixture({ permission: 'default', existing: true });
  const result = await push.reconcileDevicePush('account-a', fixture.client);
  assert.equal(result.active, false);
  assert.deepEqual(fixture.events, []);
});

test('automatic reconciliation does not silently enable an old-key subscription', async () => {
  const fixture = pushFixture({ existing: true, existingKey: new Uint8Array(65) });
  const result = await push.reconcileDevicePush('account-a', fixture.client);
  assert.equal(result.active, false);
  assert.match(result.error, /older notification key/);
  assert.deepEqual(actions(fixture), ['push_config']);
  assert(!fixture.events.some((event) => event[0] === 'browser-unsubscribe'));
});

test('explicit enable repairs a mismatched applicationServerKey using the actual server key', async () => {
  const fixture = pushFixture({ existing: true, existingKey: new Uint8Array(65) });
  const result = await push.enableDevicePush('account-a', fixture.client);
  assert.equal(result.active, true);
  assert(fixture.events.some((event) => event[0] === 'browser-unsubscribe'));
  assert.deepEqual(fixture.events.find((event) => event[0] === 'browser-subscribe')[1].applicationServerKey, keyBytes);
});

test('an existing browser subscription is not active until the server confirms it is saved', async () => {
  const fixture = pushFixture({ existing: true, saved: false });
  const result = await push.reconcileDevicePush('account-a', fixture.client);
  assert.equal(result.active, false);
  assert.equal(result.ok, false);
  assert.match(result.error, /did not confirm/);
});

test('wrong account and stale callers cannot save subscriptions', async () => {
  const wrong = pushFixture({ existing: true, actor: 'account-b' });
  assert.equal((await push.reconcileDevicePush('account-a', wrong.client)).ok, false);
  assert.deepEqual(actions(wrong), []);
  const stale = pushFixture({ existing: true });
  assert.equal((await push.reconcileDevicePush('account-a', stale.client, { isCurrent: () => false })).ok, false);
  assert.deepEqual(actions(stale), []);
});

test('an account change during worker readiness cannot bind the old user', async () => {
  const ready = deferred();
  const fixture = pushFixture({ existing: true, inactive: true, ready: ready.promise });
  const pending = push.reconcileDevicePush('account-a', fixture.client);
  while (!fixture.events.some((event) => event[0] === 'register')) await new Promise((resolve) => setImmediate(resolve));
  fixture.setActor('account-b');
  ready.resolve(fixture.registration);
  const result = await pending;
  assert.equal(result.active, false);
  assert.deepEqual(actions(fixture), ['push_config']);
});

test('unsubscribe requires server ok:true before browser cleanup and does not wait on SW.ready', async () => {
  const fixture = pushFixture({ existing: true, ready: new Promise(() => {}) });
  const result = await push.removeDevicePush('account-a', fixture.client);
  assert.equal(result.ok, true);
  assert.equal(fixture.subscription, null);
  assert.deepEqual(actions(fixture), ['unsubscribe']);
  assert(fixture.events.findIndex((event) => event[0] === 'invoke') < fixture.events.findIndex((event) => event[0] === 'browser-unsubscribe'));
  assert(!fixture.events.some((event) => event[0] === 'register'));
});

test('server cleanup failure still removes the browser subscription and reports a warning', async () => {
  for (const options of [{ unsubscribeOk: false }, { unsubscribeError: true }]) {
    const fixture = pushFixture({ existing: true, ...options });
    const result = await push.removeDevicePush('account-a', fixture.client);
    assert.equal(result.ok, true);
    assert.match(result.error, /server|notification/i);
    assert.equal(fixture.subscription, null);
    assert(fixture.events.some((event) => event[0] === 'browser-unsubscribe'));
  }
});

test('browser cleanup failure is surfaced even after server success', async () => {
  const fixture = pushFixture({ existing: true, browserUnsubscribe: false });
  const result = await push.removeDevicePush('account-a', fixture.client);
  assert.equal(result.ok, false);
  assert.match(result.error, /browser (could not remove|did not remove)/);
});

test('cleanup with no registration succeeds without installing a worker', async () => {
  const fixture = pushFixture({ noRegistration: true });
  assert.equal((await push.removeDevicePush('account-a', fixture.client)).ok, true);
  assert(!fixture.events.some((event) => event[0] === 'register' || event[0] === 'invoke'));
});

test('a deliberately disabled device is not recreated by automatic reconciliation', async () => {
  const fixture = pushFixture();
  const result = await push.reconcileDevicePush('account-a', fixture.client);
  assert.equal(result.ok, true);
  assert.equal(result.active, false);
  assert.deepEqual(actions(fixture), ['push_config']);
  assert(!fixture.events.some((event) => event[0] === 'browser-subscribe'));
});

test('cleanup is serialized after any in-flight subscription save', async () => {
  const saved = deferred();
  const fixture = pushFixture({ existing: true, invoke(body) {
    if (body.action === 'push_config') return { data: { ok: true, configured: true, public_key: publicKey } };
    if (body.action === 'subscribe') return saved.promise;
    return { data: { ok: true } };
  } });
  const enabling = push.reconcileDevicePush('account-a', fixture.client);
  while (!actions(fixture).includes('subscribe')) await new Promise((resolve) => setImmediate(resolve));
  const cleanup = push.removeDevicePush('account-a', fixture.client);
  saved.resolve({ data: { ok: true, subscription_saved: true } });
  await enabling;
  assert.equal((await cleanup).ok, true);
  assert.deepEqual(actions(fixture), ['push_config', 'subscribe', 'unsubscribe']);
  assert.equal(fixture.subscription, null);
});

test('timeout helper rejects stalled worker/server promises', async () => {
  await assert.rejects(push.withTimeout(new Promise(() => {}), 'Worker timed out', 5), /Worker timed out/);
});

test('bell and auth wiring includes account guards, non-realtime refreshes and cleanup before sign-out', async () => {
  const bell = await readFile('src/components/notifications/NotificationBell.tsx', 'utf8');
  const auth = await readFile('src/contexts/AuthContext.tsx', 'utf8');
  const layout = await readFile('src/components/layout/DashboardLayout.tsx', 'utf8');
  assert.match(bell, /NotificationInbox key=\{user\.id\}/);
  assert.match(bell, /current !== request\.current/);
  assert.match(bell, /window\.addEventListener\('focus', foreground\)/);
  assert.match(bell, /document\.addEventListener\('visibilitychange', foreground\)/);
  assert.match(bell, /if \(open\) \{ void refresh\(\)/);
  assert.match(bell, /NOTIFICATION_RECEIVED/);
  assert.match(bell, /45000/);
  assert.match(bell, /role="alert"/);
  assert.match(bell, /loadErrors\.length \? 'Inbox could not be fully loaded'/);
  assert.match(auth, /activeUserId\.current === userId && profileRequest\.current === request/);
  const signOut = auth.slice(auth.indexOf('const signOut = async'), auth.indexOf('const resetPassword = async'));
  assert(signOut.indexOf('await removeDevicePush') < signOut.indexOf('supabase.auth.signOut()'));
  assert.match(signOut, /if \(cleanup\.error\) toast\.warning/);
  assert.match(layout, /NotificationBell key=\{user\?\.id\}/);
});
