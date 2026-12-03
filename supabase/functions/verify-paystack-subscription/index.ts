import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
type CustomField = { variable_name?: string; value?: string | number | null };
type PaystackVerification = { status?: boolean; message?: string; data?: { id?: number; status?: string; reference?: string; amount?: number; currency?: string; metadata?: { custom_fields?: CustomField[] } | CustomField[] | null } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const normalize = (value: unknown) => String(value ?? "").trim();
const customFieldValue = (metadata: PaystackVerification["data"] extends infer D ? D extends { metadata?: infer M } ? M : never : never, variableName: string): string => {
  const fields = Array.isArray(metadata) ? metadata : metadata && typeof metadata === "object" && Array.isArray((metadata as { custom_fields?: CustomField[] }).custom_fields) ? (metadata as { custom_fields: CustomField[] }).custom_fields : [];
  return normalize(fields.find((item) => normalize(item.variable_name) === variableName)?.value);
};
const activeLearnerCount = async (admin: ReturnType<typeof createClient>, schoolId: string) => {
  const { count, error } = await admin.from("students").select("id", { count: "exact", head: true }).eq("school_id", schoolId).eq("is_active", true).eq("status", "active");
  if (error) throw new Error(`Could not count active learners: ${error.message}`);
  return Number(count || 0);
};

async function notifySubscriptionPayment(admin: ReturnType<typeof createClient>, school: any, profile: any, amount: number, reference: string, alreadyProcessed: boolean) {
  if (alreadyProcessed) return;
  const { data: contacts } = await admin.from("profiles").select("email,phone,first_name").eq("school_id", school.id).in("role", ["school_admin", "bursar"]).limit(5);
  const contact = (contacts || []).find((row: any) => row.email || row.phone) || profile;
  const jobs: Promise<unknown>[] = [];
  const resendKey = Deno.env.get("RESEND_API_KEY") || "";
  if (resendKey && contact?.email) jobs.push(fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: Deno.env.get("RESEND_FROM_EMAIL") || "Zamifu Analytics <notifications@zamifu.company>", to: [contact.email], subject: "Payment Successful — Subscription Activated", html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033"><h2>Congratulations and welcome to Zamifu Analytics!</h2><p>Your subscription for <strong>${school.name}</strong> is active.</p><p>Receipt: KES ${Number(amount).toLocaleString("en-KE")} · Reference: ${reference}</p><p>Your school portal is now unlocked. Thank you for choosing Zamifu.</p></div>` }) }));
  const olympusToken = Deno.env.get("OLYMPUS_API_TOKEN") || "";
  if (olympusToken && contact?.phone) jobs.push(fetch("https://sms.ots.co.ke/api/v3/sms/send", { method: "POST", headers: { Authorization: `Bearer ${olympusToken}`, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ recipient: String(contact.phone).trim().replace(/\s/g, "").replace(/^0/, "254").replace(/^\+/, ""), sender_id: Deno.env.get("OLYMPUS_SENDER_ID") || "ZAMIFU", type: "plain", message: `Congratulations! Welcome to Zamifu Analytics. Payment of KES ${amount} was successful. ${school.name} portal is now unlocked. Ref: ${reference}` }) }));
  await Promise.allSettled(jobs);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Missing authorization header" }, 401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!supabaseUrl || !serviceRoleKey || !anonKey) return json({ error: "Supabase server configuration is incomplete" }, 500);
    if (!paystackSecret) return json({ error: "Paystack server verification is not configured" }, 503);
    const callerClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: userData, error: userError } = await callerClient.auth.getUser();
    if (userError || !userData.user) return json({ error: "Invalid authorization token" }, 401);
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: profile, error: profileError } = await admin.from("profiles").select("school_id, role, email, first_name, last_name").eq("id", userData.user.id).maybeSingle();
    if (profileError || !profile?.school_id) return json({ error: "Authenticated user is not linked to a school" }, 403);
    if (!["school_admin", "super_admin", "master_super_admin", "reseller_super_admin"].includes(String(profile.role))) return json({ error: "Only an authorized school administrator can activate a school subscription" }, 403);
    const body = await req.json().catch(() => ({}));
    const reference = normalize(body?.reference);
    if (!reference) return json({ error: "Payment reference is required" }, 400);
    const { data: school, error: schoolError } = await admin.from("schools").select("id, name, billing_learner_count, fee_per_learner_per_term, fee_per_learner_per_year").eq("id", profile.school_id).maybeSingle();
    if (schoolError || !school) return json({ error: "School could not be found" }, 404);
    const verificationResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${paystackSecret}`, "Content-Type": "application/json" } });
    const verification = await verificationResponse.json() as PaystackVerification;
    const transaction = verification.data;
    if (!verificationResponse.ok || !verification.status || !transaction) return json({ error: "Paystack could not verify this transaction", detail: verification.message || "Verification failed" }, 402);
    if (String(transaction.status).toLowerCase() !== "success") return json({ error: "Payment is not successful" }, 402);
    if (normalize(transaction.reference) !== reference) return json({ error: "Payment reference mismatch" }, 409);
    if (normalize(transaction.currency).toUpperCase() !== "KES") return json({ error: "Only KES payments are accepted" }, 400);
    const schoolFromMetadata = customFieldValue(transaction.metadata, "school_id");
    if (!schoolFromMetadata || schoolFromMetadata !== String(school.id)) return json({ error: "Payment is not linked to this school" }, 409);
    const plan = customFieldValue(transaction.metadata, "subscription_plan");
    if (!["full_access_20", "full_access_50"].includes(plan)) return json({ error: "Only term and annual full-access subscriptions are available" }, 409);
    const period = customFieldValue(transaction.metadata, "period") || "One Term";
    const isAnnual = period.toLowerCase().includes("annual") || period.toLowerCase().includes("year");
    if ((isAnnual && plan !== "full_access_50") || (!isAnnual && plan !== "full_access_20")) return json({ error: "Subscription plan and billing period do not match" }, 409);
    const configuredFee = Number(isAnnual ? school.fee_per_learner_per_year : school.fee_per_learner_per_term);
    const defaultFee = isAnnual ? 20 : 10;
    const expectedFee = Number.isFinite(configuredFee) && configuredFee > 0 ? Math.round(configuredFee) : defaultFee;
    const feeFromMetadata = Number(customFieldValue(transaction.metadata, "fee_per_learner"));
    if (feeFromMetadata !== expectedFee) return json({ error: "Payment price does not match this school's configured price" }, 409);
    const learnersFromMetadata = Number(customFieldValue(transaction.metadata, "learners_count"));
    const activeCount = await activeLearnerCount(admin, String(school.id));
    const learnerCount = Number(school.billing_learner_count) > 0 ? Number(school.billing_learner_count) : activeCount;
    if (!Number.isSafeInteger(learnerCount) || learnerCount <= 0) return json({ error: "Set a positive billing learner count or add active learners before paying" }, 400);
    if (learnersFromMetadata !== learnerCount) return json({ error: "The billing learner count changed before verification. Please restart payment." }, 409);
    const expectedAmountKsh = learnerCount * expectedFee;
    if (Number(transaction.amount) !== expectedAmountKsh * 100) return json({ error: "Payment amount does not match the current learner count and configured school pricing" }, 409);
    const { data: activation, error: activationError } = await admin.rpc("record_verified_school_payment", { p_school_id: school.id, p_payment_reference: reference, p_paystack_transaction_id: transaction.id ? String(transaction.id) : null, p_learners_count: learnerCount, p_fee_per_learner: expectedFee, p_amount: expectedAmountKsh, p_currency: "KES", p_term_label: period, p_paid_by_email: profile.email || userData.user.email || null, p_paid_by_name: [profile.first_name, profile.last_name].filter(Boolean).join(" ") || null });
    if (activationError) {
      console.error("Verified Paystack payment activation failed", activationError.message);
      return json({ error: "Payment was verified but subscription activation failed. Support must review this reference." }, 500);
    }
    await notifySubscriptionPayment(admin, school, profile, expectedAmountKsh, reference, Boolean(activation?.already_processed));
    return json({ ok: true, reference, learnerCount, amountKsh: expectedAmountKsh, billingPeriod: period, subscription: activation });
  } catch (error) {
    console.error("Paystack verification error", error instanceof Error ? error.message : "unknown error");
    return json({ error: "Payment verification failed. Please try again or contact support." }, 500);
  }
});
