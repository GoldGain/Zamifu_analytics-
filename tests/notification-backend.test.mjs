import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createECDH } from 'node:crypto';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../supabase/functions/notification-center/index.ts', import.meta.url), 'utf8');
function backend(tables = {}, env = {}) {
  const inserts = [];
  const query = (table) => {
    let rows = [...(tables[table] || [])];
    const q = {
      select() { return q; }, order() { return q; },
      eq(k, v) { rows = rows.filter(r => r[k] === v); return q; },
      in(k, values) { rows = rows.filter(r => values.includes(r[k])); return q; },
      limit(n) { rows = rows.slice(0, n); return q; },
      range(a, b) { return Promise.resolve({ data: rows.slice(a, b + 1), error: null }); },
      maybeSingle() { return Promise.resolve({ data: rows[0] || null, error: null }); },
      insert(r) { inserts.push({ table, rows: r }); return Promise.resolve({ error: null }); },
      then(resolve, reject) { return Promise.resolve({ data: rows, error: null }).then(resolve, reject); },
    };
    return q;
  };
  const context = vm.createContext({ Buffer, createECDH, console, URL, Set, Map, Date, Response, Deno: { env: { get: k => env[k] }, serve() {} }, webpush: { setVapidDetails() {}, sendNotification() { throw new Error('No test may contact a real push service'); } } });
  const js = ts.transpileModule(source.replace(/^import .*;\n/gm, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText.replace(/export \{\};?/, '');
  vm.runInContext(js, context);
  return { context, admin: { from: query }, inserts };
}
const school = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const id = n => `${String(n).padStart(8, '0')}-0000-0000-0000-000000000001`;

test('VAPID public half is derived from the existing private half, never hardcoded or rotated', () => {
  const key = createECDH('prime256v1'); key.generateKeys();
  const privateKey = key.getPrivateKey().toString('base64url');
  const { context } = backend({}, { VAPID_PRIVATE_KEY: privateKey });
  assert.equal(context.pushConfiguration().public_key, key.getPublicKey().toString('base64url'));
  assert.equal(context.pushConfiguration().configured, true);
  assert.equal(backend({}, { VAPID_PRIVATE_KEY: `  ${privateKey}=\n` }).context.pushConfiguration().configured, true);
  assert.equal(backend({}, { VAPID_PRIVATE_KEY: Buffer.from(key.getPrivateKey()).toString('base64') }).context.pushConfiguration().configured, true);
  assert.equal(backend().context.pushConfiguration().configured, false);
  assert.equal(backend({}, { VAPID_PRIVATE_KEY: 'bad-key' }).context.pushConfiguration().configured, false);
});

test('Reseller specific school admin uses profiles.id and rejects foreign-school recipient', async () => {
  const { context, admin } = backend({ profiles: [{ id: id(1), role: 'school_admin', school_id: school, is_active: true }, { id: id(2), role: 'school_admin', school_id: other, is_active: true }] });
  const targets = await context.resolveResellerAudience(admin, school, 'specific_individuals', [id(1)]);
  assert.deepEqual(JSON.parse(JSON.stringify(targets)).map(r => r.id), [id(1)]);
  await assert.rejects(() => context.resolveResellerAudience(admin, school, 'specific_individuals', [id(2)]), /not active accounts in this school/);
});

test('All Teachers and overlapping teacher/DOS role groups are recipient-scoped and deduplicated', async () => {
  const { context, admin } = backend({ profiles: [{ id: id(1), role: 'teacher', school_id: school, is_active: true }, { id: id(2), role: 'teacher', school_id: school, is_active: true }, { id: id(3), role: 'teacher', school_id: other, is_active: true }, { id: id(4), role: 'teacher', school_id: school, is_active: false }], teachers: [{ id: id(10), profile_id: id(1), school_id: school, is_active: true, is_dean_of_studies: true }], schools: [{ id: school }] });
  const targets = await context.resolveResellerAudience(admin, school, 'selected_groups', ['teachers_only', 'dos_only']);
  assert.deepEqual(JSON.parse(JSON.stringify(targets)).map(r => r.id), [id(1), id(2)]);
});

test('Individual parent and student selections are permitted only in the sender school', async () => {
  const { context, admin } = backend({ profiles: [{ id: id(1), role: 'parent', school_id: school, is_active: true }, { id: id(2), role: 'student', school_id: school, is_active: true }] });
  const targets = await context.resolveAudience(admin, { role: 'school_admin' }, school, 'specific_individuals', null, [id(1), id(2)]);
  assert.equal(targets.length, 2);
  await assert.rejects(() => context.resolveAudience(admin, { role: 'teacher' }, school, 'specific_individuals', null, [id(1)]), /not available/);
});

test('Each recipient gets a persisted targeted inbox row even when no push subscription exists', async () => {
  const { context, admin, inserts } = backend();
  const result = await context.insertNotifications(admin, { id: id(9) }, { id: school }, 'teachers_only', null, [{ id: id(1), role: 'teacher', school_id: school }], 'Test', 'Message');
  assert.equal(result.notifications_created, 1);
  assert.equal(result.push.attempted, 0);
  assert.equal(inserts[0].table, 'targeted_notifications');
  assert.equal(inserts[0].rows[0].target_user_id, id(1));
});

test('Push endpoint allowlist rejects SSRF and non-HTTPS endpoints', () => {
  const { context } = backend();
  assert.equal(context.endpointAllowed('https://fcm.googleapis.com/fcm/send/example'), true);
  assert.equal(context.endpointAllowed('https://web.push.apple.com/example'), true);
  assert.equal(context.endpointAllowed('http://localhost/private'), false);
  assert.equal(context.endpointAllowed('https://fcm.googleapis.com.evil.example/private'), false);
});

function worker() {
  const handlers = {};
  const notifications = [];
  const context = vm.createContext({ URL, Response, console, self: { location: { origin: 'https://zamifu.company' }, addEventListener: (name, fn) => handlers[name] = fn, registration: { showNotification: async (title, options) => notifications.push({ title, options }) }, clients: { matchAll: async () => [], openWindow: async url => url } } });
  vm.runInContext(fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), context);
  return { context, handlers, notifications };
}

test('Service worker displays both JSON and plain-text pushes with a safe same-origin URL', async () => {
  for (const payload of [{ json: () => ({ title: 'School update', body: 'Hello', url: '/school-admin' }) }, { json: () => { throw new Error('plain text'); }, text: () => 'Hello' }]) {
    const { handlers, notifications } = worker();
    let promise;
    handlers.push({ data: payload, waitUntil: p => promise = p });
    await promise;
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].options.body, 'Hello');
    assert.ok(notifications[0].options.data.url.startsWith('https://zamifu.company/'));
  }
  const { context } = worker();
  assert.equal(context.notificationUrl('https://evil.example/'), 'https://zamifu.company/');
});

test('All required roles use the bell, DOS inherits teacher and Reseller is excluded', () => {
  const layout = fs.readFileSync(new URL('../src/components/layout/DashboardLayout.tsx', import.meta.url), 'utf8');
  const mount = layout.split('\n').find(line => line.includes('<NotificationBell'));
  for (const role of ['school_admin', 'teacher', 'bursar', 'store_keeper', 'student', 'parent']) assert.ok(mount.includes(`'${role}'`));
  assert.ok(!mount.includes("'reseller_super_admin'"));
  assert.match(fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'), /dean-of-studies/);
});
