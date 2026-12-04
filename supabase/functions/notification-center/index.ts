import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { createECDH } from "node:crypto";

const STAFF_ROLES = ["teacher", "bursar", "store_keeper", "librarian"];
const RECIPIENT_ROLES = [...STAFF_ROLES, "school_admin", "parent", "student"];
const RESELLER_AUDIENCES = new Set(["all_staff", "selected_groups", "specific_individuals", "admins_only", "teachers_only", "dos_only", "bursars_only", "librarians_only", "store_keepers_only", "parents_only", "students_only"]);
const ADMIN_AUDIENCES = new Set(["all_staff", "specific_staff", "specific_individuals", "class_parents", "all_parents", "class_students", "all_students"]);
const MAX_RECIPIENTS = 10000;
const MAX_MESSAGE_LENGTH = 1800;
const PUSH_CONCURRENCY = 25;
const PUSH_TIME_BUDGET_MS = 60000;

type Profile = { id: string; role: string; school_id: string | null; first_name?: string | null; last_name?: string | null; is_active?: boolean | null };
type Recipient = { id: string; role: string; school_id?: string | null };
type VapidKeys = { privateKey: string; publicKey: string; source: "environment" | "database" };

function base64UrlBytes(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

// Secrets are frequently pasted with a trailing newline or surrounding spaces.
// Accept base64url and standard base64, strip whitespace, and require a real
// 32-byte P-256 scalar before using the value.
function normalizeVapidPrivateKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().replace(/\s+/g, "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(normalized)) return null;
  const bytes = base64UrlBytes(normalized);
  return bytes.length === 32 ? normalized : null;
}

function publicKeyFor(privateKey: string) {
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(base64UrlBytes(privateKey));
  return ecdh.getPublicKey().toString("base64url");
}

function generateVapidPair() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    privateKey: ecdh.getPrivateKey().toString("base64url"),
    publicKey: ecdh.getPublicKey().toString("base64url"),
  };
}

function environmentVapidPrivateKey() {
  for (const name of ["ANALYTICS_VAPID_PRIVATE_KEY", "VAPID_PRIVATE_KEY"]) {
    const key = normalizeVapidPrivateKey(Deno.env.get(name));
    if (!key) continue;
    try {
      publicKeyFor(key);
      return key;
    } catch {
      console.warn(`Ignoring ${name}: not a valid P-256 private key.`);
    }
  }
  return null;
}

let vapidKeysPromise: Promise<VapidKeys> | null = null;

// The private key in the function secret wins when it is usable. Otherwise a
// key pair is created once and kept in the service-role-only key store, so a
// missing or corrupted secret can never break subscriptions or bulk sends.
function loadVapidKeys(admin: any): Promise<VapidKeys> {
  if (!vapidKeysPromise) {
    vapidKeysPromise = resolveVapidKeys(admin).catch((error) => {
      vapidKeysPromise = null;
      throw error;
    });
  }
  return vapidKeysPromise;
}

async function resolveVapidKeys(admin: any): Promise<VapidKeys> {
  const environmentKey = environmentVapidPrivateKey();
  if (environmentKey) {
    return { privateKey: environmentKey, publicKey: publicKeyFor(environmentKey), source: "environment" };
  }
  const { data, error } = await admin.from("push_vapid_keys").select("private_key").eq("id", 1).maybeSingle();
  if (error) throw new Error("Unable to read the push notification key store.");
  const stored = normalizeVapidPrivateKey(data?.private_key);
  if (stored) return { privateKey: stored, publicKey: publicKeyFor(stored), source: "database" };

  const generated = generateVapidPair();
  const { error: insertError } = await admin.from("push_vapid_keys").insert({
    id: 1, public_key: generated.publicKey, private_key: generated.privateKey, created_at: new Date().toISOString(),
  });
  if (!insertError) return { privateKey: generated.privateKey, publicKey: generated.publicKey, source: "database" };

  // Another instance may have created the pair first; always use the stored one.
  const { data: raced, error: racedError } = await admin.from("push_vapid_keys").select("private_key").eq("id", 1).maybeSingle();
  const racedKey = normalizeVapidPrivateKey(raced?.private_key);
  if (racedError || !racedKey) throw new Error("Unable to initialize push notification keys.");
  return { privateKey: racedKey, publicKey: publicKeyFor(racedKey), source: "database" };
}

async function pushConfiguration(admin: any) {
  try {
    const keys = await loadVapidKeys(admin);
    return { configured: true, public_key: keys.publicKey, key_source: keys.source, warning: null as string | null };
  } catch (error: any) {
    console.error("Push configuration failed:", error?.message || error);
    return { configured: false, public_key: null, key_source: null, warning: "Phone notifications are temporarily unavailable. Please try again later." };
  }
}

function corsHeaders(origin: string | null) {
  const allowed = new Set([
    "https://zamifu.company",
    "https://zamifu-analytics.vercel.app",
    "https://zamifu-analytics-goldgain-3350s-projects.vercel.app",
  ]);
  const localOrigin = !!origin && /^https?:\/\/localhost(?::\d+)?$/.test(origin);
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (!origin || allowed.has(origin) || localOrigin) headers["Access-Control-Allow-Origin"] = origin || "https://zamifu.company";
  return headers;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
}

function cleanText(value: unknown, max: number) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}

function unique<T>(values: T[]) {
  return [...new Set(values)];
}

async function fetchAllRows(buildQuery: () => any, maxRows = MAX_RECIPIENTS + 1) {
  const rows: any[] = [];
  const pageSize = 1000;
  while (rows.length < maxRows) {
    const { data, error } = await buildQuery().range(rows.length, Math.min(rows.length + pageSize - 1, maxRows - 1));
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows.slice(0, maxRows);
}

function endpointAllowed(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 2048) return false;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
    const host = url.hostname.toLowerCase();
    return host === "fcm.googleapis.com" || host === "android.googleapis.com" ||
      host === "web.push.apple.com" || host === "api.push.apple.com" ||
      host === "updates.push.services.mozilla.com" || host.endsWith(".push.services.mozilla.com") ||
      host === "notify.windows.com" || host.endsWith(".notify.windows.com");
  } catch { return false; }
}

async function getActor(admin: any, id: string): Promise<Profile | null> {
  const { data, error } = await admin.from("profiles")
    .select("id, role, school_id, first_name, last_name, is_active")
    .eq("id", id).maybeSingle();
  if (error) throw error;
  return data && data.is_active !== false ? data as Profile : null;
}

async function resellerSchoolIds(userClient: any): Promise<Array<{ id: string; name: string }>> {
  const { data, error } = await userClient.rpc("get_reseller_communication_schools");
  if (error) throw new Error("Unable to verify reseller school access.");
  return (data || []).map((row: any) => ({ id: String(row.id), name: String(row.name || "School") }));
}

async function schoolScope(admin: any, userClient: any, actor: Profile, schoolId: string) {
  if (!schoolId) throw new Error("Choose a school.");
  if (actor.role === "school_admin") {
    if (!actor.school_id || actor.school_id !== schoolId) throw new Error("You can only message users in your own school.");
    const { data, error } = await admin.from("schools").select("id, name").eq("id", schoolId).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("School not found.");
    return data;
  }
  if (actor.role === "reseller_super_admin") {
    const schools = await resellerSchoolIds(userClient);
    const match = schools.find((school) => school.id === schoolId);
    if (!match) throw new Error("This school is outside your reseller account.");
    return match;
  }
  throw new Error("Only School Admins and Reseller Admins can send targeted notifications.");
}

async function profileRecipients(admin: any, schoolId: string, roles: string[]): Promise<Recipient[]> {
  if (!roles.length) return [];
  const rows = await fetchAllRows(() => admin.from("profiles").select("id, role, school_id")
    .eq("school_id", schoolId).eq("is_active", true).in("role", roles).order("id"));
  return rows.map((row: any) => ({ id: row.id, role: row.role, school_id: row.school_id }));
}

async function resolveResellerAudience(admin: any, schoolId: string, audience: string, userIds: unknown): Promise<Recipient[]> {
  if (audience === "specific_individuals") return selectedRecipients(admin, schoolId, userIds, RECIPIENT_ROLES);
  if (audience === "dos_only") {
    const teachers = await profileRecipients(admin, schoolId, ["teacher"]);
    const staffRows = await fetchAllRows(() => admin.from("teachers")
      .select("id, profile_id, is_dean_of_studies").eq("school_id", schoolId).eq("is_active", true).order("id"));
    const { data: school, error: schoolError } = await admin.from("schools")
      .select("dean_of_studies_id").eq("id", schoolId).maybeSingle();
    if (schoolError) throw schoolError;
    const dosIds = new Set((staffRows || [])
      .filter((row: any) => row.is_dean_of_studies || row.id === school?.dean_of_studies_id)
      .map((row: any) => row.profile_id));
    return teachers.filter((teacher) => dosIds.has(teacher.id));
  }
  const roles: Record<string, string[]> = {
    all_staff: STAFF_ROLES,
    admins_only: ["school_admin"],
    teachers_only: ["teacher"],
    bursars_only: ["bursar"],
    librarians_only: ["librarian"],
    store_keepers_only: ["store_keeper"],
    parents_only: ["parent"],
    students_only: ["student"],
  };
  if (audience === "selected_groups") {
    if (!Array.isArray(userIds) || userIds.length === 0 || userIds.length > 20) throw new Error("Select at least one role group.");
    const validGroupIds = new Set([...Object.keys(roles), "dos_only"]);
    const groupIds = unique(userIds.filter((id): id is string => typeof id === "string" && validGroupIds.has(id)));
    if (groupIds.length !== userIds.length) throw new Error("Invalid role group selection.");
    const recipients = await profileRecipients(admin, schoolId, unique(groupIds.filter((id) => id !== "dos_only").flatMap((id) => roles[id])));
    if (groupIds.includes("dos_only")) recipients.push(...await resolveResellerAudience(admin, schoolId, "dos_only", []));
    return unique(recipients.map((recipient) => recipient.id)).map((id) => recipients.find((recipient) => recipient.id === id)!);
  }
  return profileRecipients(admin, schoolId, roles[audience] || []);
}

async function studentsInClass(admin: any, schoolId: string, classId: string | null) {
  return await fetchAllRows(() => {
    let query = admin.from("students").select("id, profile_id, parent_id")
      .eq("school_id", schoolId).eq("is_active", true).order("id");
    if (classId) query = query.eq("class_id", classId);
    return query;
  });
}

async function activeStudentRecipients(admin: any, schoolId: string, students: any[]): Promise<Recipient[]> {
  const studentProfileIds = new Set(students.map((row) => row.profile_id).filter((id: unknown): id is string => typeof id === "string"));
  if (!studentProfileIds.size) return [];
  const profiles = await profileRecipients(admin, schoolId, ["student"]);
  return profiles.filter((profile) => studentProfileIds.has(profile.id));
}

async function linkedParentRecipients(admin: any, schoolId: string, students: any[]): Promise<Recipient[]> {
  const studentIds = students.map((row) => row.id).filter(Boolean);
  const parentIds = new Set(students.map((row) => row.parent_id).filter((id: unknown): id is string => typeof id === "string"));
  for (let index = 0; index < studentIds.length; index += 250) {
    const batch = studentIds.slice(index, index + 250);
    const links = await fetchAllRows(() => admin.from("parent_student_links").select("parent_id")
      .in("student_id", batch).order("parent_id"), Math.min(MAX_RECIPIENTS * 2, 20001));
    for (const row of links) if (typeof row.parent_id === "string") parentIds.add(row.parent_id);
  }
  if (!parentIds.size) return [];
  const profiles = await profileRecipients(admin, schoolId, ["parent"]);
  return profiles.filter((profile) => parentIds.has(profile.id));
}

async function selectedRecipients(admin: any, schoolId: string, userIds: unknown, roles: string[]): Promise<Recipient[]> {
  if (!Array.isArray(userIds) || userIds.length === 0 || userIds.length > 200) throw new Error("Select one or more recipients.");
  const ids = unique(userIds.filter((id): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)));
  if (ids.length !== userIds.length) throw new Error("Invalid recipient selection.");
  const { data, error } = await admin.from("profiles").select("id, role, school_id")
    .eq("school_id", schoolId).eq("is_active", true).in("role", roles).in("id", ids).limit(200);
  if (error) throw error;
  if ((data || []).length !== ids.length) throw new Error("The selected recipients are not active accounts in this school. Refresh and select again.");
  return data as Recipient[];
}

async function resolveAudience(admin: any, actor: Profile, schoolId: string, audience: string, classId: string | null, userIds: unknown): Promise<Recipient[]> {
  if (actor.role === "reseller_super_admin") {
    if (!RESELLER_AUDIENCES.has(audience)) throw new Error("That audience is not available to Reseller Admins.");
    return resolveResellerAudience(admin, schoolId, audience, userIds);
  }
  if (actor.role !== "school_admin" || !ADMIN_AUDIENCES.has(audience)) throw new Error("That audience is not available to your role.");
  if (audience === "all_staff") return profileRecipients(admin, schoolId, STAFF_ROLES);
  if (audience === "specific_staff" || audience === "specific_individuals") {
    return selectedRecipients(admin, schoolId, userIds, audience === "specific_staff" ? STAFF_ROLES : RECIPIENT_ROLES);
  }
  if (audience === "all_parents") return profileRecipients(admin, schoolId, ["parent"]);
  if (audience === "all_students") {
    const students = await studentsInClass(admin, schoolId, null);
    return activeStudentRecipients(admin, schoolId, students);
  }
  if (audience === "class_parents" || audience === "class_students") {
    if (!classId) throw new Error("Choose a class.");
    const { data: schoolClass, error: classError } = await admin.from("classes").select("id")
      .eq("id", classId).eq("school_id", schoolId).eq("is_active", true).maybeSingle();
    if (classError) throw classError;
    if (!schoolClass) throw new Error("The selected class is not active in this school.");
    const students = await studentsInClass(admin, schoolId, classId);
    if (audience === "class_students") {
      return activeStudentRecipients(admin, schoolId, students);
    }
    return linkedParentRecipients(admin, schoolId, students);
  }
  throw new Error("Unsupported audience.");
}

async function saveSubscription(admin: any, userId: string, subscription: any) {
  const { endpoint, keys: { p256dh, auth } } = subscription;
  const { error } = await admin.from("targeted_push_subscriptions").upsert({
    user_id: userId, endpoint, p256dh, auth, subscription, updated_at: new Date().toISOString(),
  }, { onConflict: "endpoint" });
  if (error) throw error;
  // Preserve the shared legacy table contract; do not add a uniqueness constraint.
  // Rebind only this browser endpoint, never another device or another user's inbox.
  const { data: existing, error: readError } = await admin.from("push_subscriptions")
    .select("id").eq("subscription->>endpoint", endpoint).limit(1);
  if (readError) throw readError;
  const result = existing?.length
    ? await admin.from("push_subscriptions").update({ user_id: userId, subscription }).eq("subscription->>endpoint", endpoint)
    : await admin.from("push_subscriptions").insert({ user_id: userId, subscription });
  if (result.error) throw result.error;
}

async function removeSubscription(admin: any, userId: string, endpoint: string) {
  const results = await Promise.all([
    admin.from("targeted_push_subscriptions").delete().eq("user_id", userId).eq("endpoint", endpoint),
    admin.from("push_subscriptions").delete().eq("user_id", userId).eq("subscription->>endpoint", endpoint),
  ]);
  const failed = results.find((result) => result.error);
  if (failed) throw failed.error;
}

async function pushOnlyToRecipients(admin: any, recipients: Recipient[], payload: { title: string; body: string; url: string }) {
  const ids = unique(recipients.map((row) => row.id));
  if (!ids.length) return { attempted: 0, sent: 0, failed: 0, warning: null as string | null };
  const subscriptions: any[] = [];
  try {
    for (let start = 0; start < ids.length; start += 250) {
      const batchIds = ids.slice(start, start + 250);
      const rows = await fetchAllRows(() => admin.from("targeted_push_subscriptions")
        .select("user_id, endpoint, p256dh, auth, subscription").in("user_id", batchIds).order("id"), 5001);
      subscriptions.push(...rows);
    }
  } catch {
    return { attempted: 0, sent: 0, failed: 0, warning: "Notifications saved; targeted push subscriptions could not be read." };
  }
  const seenEndpoints = new Set<string>();
  const eligible = subscriptions.filter((row: any) => {
    const endpoint = row.endpoint || row.subscription?.endpoint;
    if (seenEndpoints.has(endpoint)) return false;
    seenEndpoints.add(endpoint);
    return endpointAllowed(endpoint) &&
      (row.p256dh || row.subscription?.keys?.p256dh) && (row.auth || row.subscription?.keys?.auth);
  });
  if (!eligible.length) return { attempted: 0, sent: 0, failed: 0, warning: null as string | null };
  let keys: VapidKeys;
  try {
    keys = await loadVapidKeys(admin);
  } catch {
    return { attempted: eligible.length, sent: 0, failed: eligible.length, warning: "Phone notifications are temporarily unavailable; inbox messages were saved." };
  }
  let sent = 0;
  let failed = 0;
  try {
    webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:admin@zamifu.company", keys.publicKey, keys.privateKey);
  } catch {
    return { attempted: eligible.length, sent: 0, failed: eligible.length, warning: "VAPID configuration is invalid." };
  }
  const message = JSON.stringify({ title: payload.title, body: payload.body, url: payload.url || "/" });
  const deadline = Date.now() + PUSH_TIME_BUDGET_MS;
  // A bounded worker pool keeps "All Schools" sends from opening thousands of
  // sockets at once while still finishing well inside the function time limit.
  let cursor = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped && cursor < eligible.length) {
      if (Date.now() > deadline) { stopped = true; break; }
      const row = eligible[cursor++];
      const subscription = {
        endpoint: row.endpoint || row.subscription.endpoint,
        keys: {
          p256dh: row.p256dh || row.subscription?.keys?.p256dh,
          auth: row.auth || row.subscription?.keys?.auth,
        },
      };
      try {
        await webpush.sendNotification(subscription, message, { TTL: 86400 });
        sent++;
      } catch (error: any) {
        failed++;
        const status = Number(error?.statusCode || error?.status || 0);
        const reason = String(error?.body || error?.message || "").toLowerCase();
        console.warn("Analytics web push rejected", { status, user_id: row.user_id });
        // 404/410 are expired endpoints. A VAPID hash mismatch means the device
        // subscribed with an older key; removing it lets the next app open rebind.
        if (status === 404 || status === 410 || (status === 403 && reason.includes("mismatch"))) {
          await removeSubscription(admin, row.user_id, subscription.endpoint).catch(() => console.warn("Unable to remove an expired Analytics subscription"));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PUSH_CONCURRENCY, eligible.length) }, worker));
  const deferred = eligible.length - cursor;
  const warning = deferred
    ? `Some phone alerts are still queued (${deferred} of ${eligible.length}). Inbox messages were saved and delivery will retry on the next send.`
    : failed
      ? "Some push services rejected delivery. Enable alerts again on the affected devices; inbox messages are saved."
      : null;
  return { attempted: eligible.length, sent, failed, deferred, warning };
}

async function insertNotifications(admin: any, actor: Profile, school: any, audience: string, classId: string | null, recipients: Recipient[], title: string, message: string, type = "targeted_message", actionUrl: string | null = null) {
  const byId = new Map(recipients.map((recipient) => [recipient.id, recipient]));
  recipients = [...byId.values()];
  if (recipients.length > MAX_RECIPIENTS) throw new Error(`This audience is larger than the ${MAX_RECIPIENTS.toLocaleString()} recipient safety limit.`);
  if (!recipients.length) return { notifications_created: 0, push: { attempted: 0, sent: 0, failed: 0, warning: null } };
  const rows = recipients.map((recipient) => ({
    target_user_id: recipient.id,
    school_id: recipient.school_id || school.id,
    sender_id: actor.id,
    target_role: recipient.role,
    target_group: audience,
    target_class_id: classId,
    title,
    message,
    type,
    is_read: false,
    action_url: actionUrl,
    created_at: new Date().toISOString(),
  }));
  const { error } = await admin.from("targeted_notifications").insert(rows);
  if (error) throw new Error("Unable to save notifications. Please retry.");
  const push = await pushOnlyToRecipients(admin, recipients, { title, body: message, url: actionUrl || "/" });
  return { notifications_created: rows.length, push };
}

async function individualOptions(admin: any, schoolId: string) {
  return (await fetchAllRows(() => admin.from("profiles").select("id, role, first_name, last_name")
    .eq("school_id", schoolId).eq("is_active", true).in("role", RECIPIENT_ROLES).order("id")))
    .map((row: any) => ({ id: row.id, role: row.role, name: `${row.first_name || ""} ${row.last_name || ""}`.trim() || "User" }));
}

async function getOptions(admin: any, userClient: any, actor: Profile, requestedSchoolId?: string) {
  if (actor.role === "reseller_super_admin") {
    const schools = await resellerSchoolIds(userClient);
    if (requestedSchoolId && requestedSchoolId !== "__all_schools__") {
      if (!schools.some((school) => school.id === requestedSchoolId)) throw new Error("This school is outside your reseller account.");
      return { schools, classes: [], staff: [], individuals: await individualOptions(admin, requestedSchoolId) };
    }
    return { schools, classes: [], staff: [], individuals: [] };
  }
  if (actor.role !== "school_admin" || !actor.school_id) throw new Error("Only School Admins and Reseller Admins can use this composer.");
  const [{ data: school, error: schoolError }, { data: classes, error: classError }] = await Promise.all([
    admin.from("schools").select("id, name").eq("id", actor.school_id).maybeSingle(),
    admin.from("classes").select("id, name, stream, stream_name").eq("school_id", actor.school_id).eq("is_active", true).order("name").limit(1000),
  ]);
  if (schoolError || classError) throw new Error("Unable to load notification audiences.");
  const staffRows = await fetchAllRows(() => admin.from("profiles").select("id, role, first_name, last_name")
    .eq("school_id", actor.school_id).eq("is_active", true).in("role", STAFF_ROLES).order("first_name"), 2000);
  return {
    schools: school ? [school] : [],
    classes: classes || [],
    staff: staffRows.map((row: any) => ({ id: row.id, role: row.role, name: `${row.first_name || ""} ${row.last_name || ""}`.trim() || "Staff member" })),
    individuals: await individualOptions(admin, actor.school_id),
  };
}

async function handleSystemNotice(admin: any, actor: Profile, body: any) {
  if (actor.role !== "school_admin" || !actor.school_id) throw new Error("This results notice is restricted to the School Admin for the class.");
  const classId = String(body.class_id || "");
  const { data: schoolClass, error } = await admin.from("classes").select("id, school_id, name, stream, stream_name")
    .eq("id", classId).eq("school_id", actor.school_id).eq("is_active", true).maybeSingle();
  if (error) throw error;
  if (!schoolClass) throw new Error("Class not found in your school.");
  const recipients = await resolveAudience(admin, actor, actor.school_id, "class_parents", classId, []);
  const title = "Results Available";
  const term = cleanText(body.term, 100);
  const assessment = cleanText(body.assessment, 100);
  const stream = [schoolClass.name, schoolClass.stream_name || schoolClass.stream].filter(Boolean).join(" ");
  const message = cleanText(body.message, MAX_MESSAGE_LENGTH) || `Results for ${stream}${term ? ` — ${term}` : ""}${assessment ? ` (${assessment})` : ""} are now available. Check your child's report card.`;
  return await insertNotifications(admin, actor, { id: actor.school_id }, "class_parents", classId, recipients, title, message, "results_published", "/parent/report-card");
}

async function handleMarksReminder(admin: any, actor: Profile, body: any) {
  if (actor.role !== "teacher" || !actor.school_id) throw new Error("Only the class teacher can request this reminder.");
  const classId = String(body.class_id || "");
  const subjectId = String(body.subject_id || "");
  const recipientId = String(body.recipient_id || "");
  const term = cleanText(body.term_name, 100) || "the selected term";
  const [{ data: teacher, error: teacherError }, { data: schoolClass, error: classError }] = await Promise.all([
    admin.from("teachers").select("profile_id, school_id, is_class_teacher, assigned_class_id, is_active").eq("profile_id", actor.id).eq("school_id", actor.school_id).maybeSingle(),
    admin.from("classes").select("id, school_id, class_teacher_id, name, stream, stream_name").eq("id", classId).eq("school_id", actor.school_id).eq("is_active", true).maybeSingle(),
  ]);
  if (teacherError || classError) throw new Error("Unable to verify class-teacher assignment.");
  if (!teacher || teacher.is_active === false || !schoolClass ||
    !(teacher.assigned_class_id === classId || (teacher.is_class_teacher && schoolClass.class_teacher_id === actor.id))) {
    throw new Error("You are not the active class teacher for this class.");
  }
  const { data: target, error: targetError } = await admin.from("profiles").select("id, role")
    .eq("id", recipientId).eq("school_id", actor.school_id).eq("is_active", true).eq("role", "teacher").maybeSingle();
  if (targetError) throw targetError;
  if (!target) throw new Error("The reminder recipient is not an active teacher in this school.");
  const { data: assignment, error: assignmentError } = await admin.from("teacher_subject_assignments")
    .select("id, teachers!inner(profile_id)").eq("school_id", actor.school_id).eq("class_id", classId)
    .eq("subject_id", subjectId).eq("is_active", true).eq("teachers.profile_id", recipientId).maybeSingle();
  if (assignmentError) throw assignmentError;
  if (!assignment) throw new Error("The selected teacher is not assigned to this subject and class.");
  const { data: subject, error: subjectError } = await admin.from("subjects").select("name").eq("id", subjectId).maybeSingle();
  if (subjectError) throw subjectError;
  const className = [schoolClass.name, schoolClass.stream_name || schoolClass.stream].filter(Boolean).join(" ");
  const subjectName = cleanText(subject?.name || body.subject_name, 100) || "the assigned subject";
  const message = `Reminder: learners in ${className} still need ${subjectName} marks for ${term}. Please complete the marks entry.`;
  return await insertNotifications(admin, actor, { id: actor.school_id }, "class_teacher_reminder", classId, [{ id: target.id, role: target.role }], "Marks entry reminder", message, "marks_reminder", "/teacher/results/assigned");
}

Deno.serve(async (req: Request) => {
  const headers = corsHeaders(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405, headers);
  const authorization = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/i.test(authorization)) return json({ error: "Authentication required." }, 401, headers);
  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !anon || !service) return json({ error: "Notification service is not configured." }, 500, headers);
    const token = authorization.replace(/^Bearer\s+/i, "");
    const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Your session is invalid or expired." }, 401, headers);
    const actor = await getActor(admin, authData.user.id);
    if (!actor) return json({ error: "Active account required." }, 403, headers);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    if (action === "push_config") return json({ ok: true, ...(await pushConfiguration(admin)) }, 200, headers);
    if (action === "options") return json({ ok: true, ...(await getOptions(admin, userClient, actor, body.school_id)) }, 200, headers);

    if (action === "subscribe") {
      const subscription = body.subscription;
      const endpoint = subscription?.endpoint;
      const p256dh = subscription?.keys?.p256dh;
      const auth = subscription?.keys?.auth;
      if (actor.role === "reseller_super_admin") return json({ error: "Reseller accounts send notifications but do not receive them." }, 403, headers);
      if (!endpointAllowed(endpoint) || typeof p256dh !== "string" || !p256dh || typeof auth !== "string" || !auth || p256dh.length > 256 || auth.length > 256) {
        return json({ error: "The push subscription is invalid." }, 400, headers);
      }
      await saveSubscription(admin, actor.id, subscription);
      return json({ ok: true, subscription_saved: true }, 200, headers);
    }

    if (action === "unsubscribe") {
      const endpoint = body.endpoint;
      if (!endpointAllowed(endpoint)) return json({ error: "The push endpoint is invalid." }, 400, headers);
      await removeSubscription(admin, actor.id, endpoint);
      return json({ ok: true }, 200, headers);
    }

    if (action === "send_targeted") {
      if (actor.role !== "school_admin" && actor.role !== "reseller_super_admin") throw new Error("Only School Admins and Reseller Admins can send targeted notifications.");
      const schoolId = String(body.school_id || "");
      const audience = String(body.audience || "");
      const classId = body.class_id ? String(body.class_id) : null;
      const isAllSchools = actor.role === "reseller_super_admin" && schoolId === "__all_schools__";
      let school: any;
      let recipients: Recipient[];
      if (isAllSchools) {
        if (!RESELLER_AUDIENCES.has(audience)) throw new Error("That audience is not available to Reseller Admins.");
        if (audience === "specific_individuals") throw new Error("Choose a single school for individual recipients.");
        const schools = await resellerSchoolIds(userClient);
        if (!schools.length) throw new Error("No schools are available in your reseller account.");
        const schoolRecipients = await Promise.all(schools.map((item) => resolveResellerAudience(admin, item.id, audience, body.user_ids)));
        recipients = schoolRecipients.flat();
        school = { id: "__all_schools__", name: "all schools" };
      } else {
        school = await schoolScope(admin, userClient, actor, schoolId);
        recipients = await resolveAudience(admin, actor, schoolId, audience, classId, body.user_ids);
      }
      const title = cleanText(body.title, 120) || `Message from ${cleanText(school.name, 80) || "your school"}`;
      const message = cleanText(body.message, MAX_MESSAGE_LENGTH);
      if (!message) throw new Error("Enter a message.");
      if (!recipients.length) throw new Error("No active accounts match this audience.");
      const result = await insertNotifications(admin, actor, school, audience, classId, recipients, title, message);
      return json({ ok: true, ...result }, 200, headers);
    }

    if (action === "results_published") {
      const result = await handleSystemNotice(admin, actor, body);
      return json({ ok: true, ...result }, 200, headers);
    }

    if (action === "marks_reminder") {
      const result = await handleMarksReminder(admin, actor, body);
      return json({ ok: true, ...result }, 200, headers);
    }

    return json({ error: "Unsupported notification action." }, 400, headers);
  } catch (error: any) {
    const message = cleanText(error?.message, 240) || "Notification request failed.";
    const status = /only |outside your|own school|not available|not the active|not assigned|choose a|select one|selected staff|selected class|no active accounts|enter a message|recipient safety limit|invalid staff/i.test(message) ? 403 : 400;
    return json({ error: message }, status, headers);
  }
});
