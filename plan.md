# Zamifu Analytics report and librarian update plan

## Scope and required behavior
- Correct the single-class PDF Performance Distribution so it classifies the exact same learner summaries with the same school grading function as Top 10 Performers; make the displayed primary thresholds match the canonical Primary CBE scale (EE 76–100%, ME 51–75%, AE 26–50%, BE 0–25%).
- Add a learner-level deviation column to the single-class Class Summary learner table, using the same prior published assessment and metric conventions as the All-Streams summary; show an em dash when no prior published assessment is available.
- Add a `librarian` staff role that a school admin can create, reset access for, and deactivate; route librarian sign-ins to the existing Library workspace only. Keep the current school-admin Library route and access intact. Restrict librarian data access to the associated school's Library tables with RLS; do not expand the shared `can_access_school` helper to other tables. Restrict school-admin provisioning to that admin's school and prevent metadata from overriding the assigned role/school.

## Implementation approach
Reuse `src/pages/dashboard/school-admin/Results.tsx`'s existing `buildStudentSummary`, `overallGradeWithBand`, and `fetchPreviousAssessment` logic. Extend `supabase/migrations` with an idempotent `user_role` enum addition and a Library-only school-scope helper/policy update for `library_books` and `library_borrowings`. Update `src/types/database.ts`, `src/pages/auth/Login.tsx`, `src/App.tsx`, and `src/components/layout/DashboardLayout.tsx` for the new role, protected route, billing lock, and minimal navigation. Add a school-admin Librarians management page modeled on `Bursars.tsx`, with a generated one-time password and reversible account deactivation. Extend and production-deploy the `create-user` and `delete-user` Supabase Edge Functions. Deploy the web source by publishing its commit to the Vercel-linked `GoldGain/Zamifu_analytics-` `main` branch.

## Existing project structure and responsibilities
- `src/pages/dashboard/school-admin/Results.tsx`: reports, class summaries, and PDF generation.
- `src/pages/dashboard/school-admin/Library.tsx`: existing school Library workspace to retain and expose to librarians.
- `src/pages/dashboard/school-admin/Bursars.tsx`: existing school-admin-managed staff pattern for list/create/reset/revoke.
- `src/pages/auth/Login.tsx`, `src/App.tsx`, `src/components/layout/DashboardLayout.tsx`, `src/types/database.ts`: role recognition, redirects, protected routes, navigation, and client role types.
- `supabase/migrations`: production role enum and RLS changes.
- `supabase/functions/create-user` and `supabase/functions/delete-user`: server-side account provisioning and revocation.

## Design decisions
Reuse the existing Zamifu school-admin dashboard style and Library page rather than introducing a new visual system. The librarian receives a small Library-only navigation, while the school admin retains the Library route and gains a separate Librarians account-management entry. Credentials are randomly generated for each new librarian rather than reusing the bursar's static default password.

# Targeted notifications and internal messaging plan (2026-11-28)

## Scope and required behavior
- Add the inbox bell to every signed-in portal except `reseller_super_admin` (including school admins, teachers/DOS, bursars, store keepers, students and parents). The dropdown shows both read and unread records and an unread badge.
- Add role-aware message composers without replacing the existing SMS composers. Resellers select an authorized school and target All Staff, Admins Only, Teachers Only, Bursars Only, Parents Only or Students Only. School admins target All Staff, selected staff, parents of a class/all parents, or students of a class/all students. Only the two authorized administrator roles can use these targeted composers; all other roles have a receive-only inbox in this workflow.
- Create one notification row per recipient. Student and parent audiences are resolved on the server from active profiles, school membership, active learners, class membership and current parent/student links; never trust a browser-supplied recipient list.
- Keep existing results-published, class-teacher reminder and trial-expiry notices working. Tighten notification reads and read-state updates to the recipient; clients cannot create/delete/retarget rows through PostgREST. Route existing client-generated notices through a server-authenticated, narrowly validated action.
- Preserve the current service-worker display/click behavior and SMS functionality. Add a per-device push subscription lifecycle and send only to the exact recipients of the committed notification rows. Push failure does not lose the in-app notification; malformed/dead endpoints are rejected or cleaned up.
- Deploy schema and Edge Functions to the active Supabase project, commit the frontend to the existing GitHub `main`, and wait for the linked Vercel production deployment to become READY. Exercise Reseller-to-Teachers with recipient and exclusion checks, School-Admin-to-specific-parent with strict class scoping, and absence of a bell in the Reseller portal. Do not send tests to real recipients. A physical mobile push screenshot depends on an opted-in mobile device.

## Implementation approach
Keep the existing Zamifu dashboard visual style and retain both SMS composer pages. Add a shared `NotificationBell` to `DashboardLayout`, using `notifications.user_id = auth.uid()` under row-level security for the inbox, and a reusable targeted composer embedded on both communication pages. Add a single JWT-authenticated Supabase Edge Function that returns scope-limited composer options, resolves recipients from authoritative tables, inserts one row per recipient with sender/audience/class metadata, and emits encrypted Web Push to subscriptions for those row recipients only. Narrow the legacy push endpoint so caller-provided `userIds` cannot trigger arbitrary pushes. Add an idempotent SQL migration for notification metadata, multi-device subscription fields/indexes, and recipient-only notification SELECT/UPDATE grants and policies. Keep service-role trial-expiry inserts intact. Change the existing class-teacher reminder and results-published client calls to authenticated, role/school/class-validated server actions. Use the existing reseller visibility RPC as the reseller's authoritative school allowlist.

## Existing project structure and responsibilities
- `src/components/layout/DashboardLayout.tsx`: shared portal shell; render the inbox bell for signed-in roles except reseller admin.
- `src/pages/dashboard/school-admin/Communicate.tsx` and `src/pages/dashboard/reseller-admin/Communicate.tsx`: retain existing SMS behavior and add the proper in-app audience composer.
- New `src/components/notifications/NotificationBell.tsx` and `TargetedNotificationComposer.tsx`: recipient-only read/unread inbox, push opt-in, and two sender modes.
- `src/hooks/usePWA.ts`, `public/sw.js`: preserve service-worker registration, push display and notification click; route subscription writes through the authenticated server function.
- `supabase/functions/notification-center/index.ts`: validated role-aware audience resolution, server-side fan-out, exact-recipient push send and system-notice compatibility actions.
- `supabase/functions/send-push-notification/index.ts`: remove insecure unauthenticated caller-selected push delivery.
- `supabase/migrations`: metadata columns, subscription endpoint fields/indexes and notification RLS/grants.
- `src/pages/dashboard/school-admin/Results.tsx`, `src/pages/dashboard/class-teacher/Dashboard.tsx`, `supabase/functions/process-trial-expiry-notifications/index.ts`: preserve existing notification events through the revised path/service-role writer.


# Income & Expenditure finance module plan (2026-11-29)

## Scope and required behavior
Add an independent school operating-income/expense ledger, with full Bursar management and School Admin read-only monitoring, to the existing React/Vite/Supabase application. Include the specified Income/Expenditure forms and categories, payment methods, three financial summaries, month/term filters, transaction lists, and monthly/termly PDFs. Protect both routes and rows by role and school; all other roles have no access. Preserve existing student Fee Management behavior and tables.

## Implementation approach
Create only an additive `school_finances` table migration, with `payment_method` alongside the specifically requested columns because the UI requires it. Use the existing `current_profile_role()` and `current_profile_school_id()` helpers plus active profile checks for strict school-scoped RLS. Bursars can SELECT/INSERT/UPDATE/DELETE their school's rows; School Admins can SELECT only; no other authenticated roles receive RLS access. Restrict inserts to the signed-in creator and prevent an update from changing the row's school or creator. Add indexes for school/type/date and school/date.

Implement one shared `src/pages/dashboard/finance/FinancePage.tsx` in explicit bursar/admin modes, with access derived from the authenticated role and school ID, and use the existing portal route guards. Put calculation, category and date-range logic in `src/lib/schoolFinance.ts`, and A4 report formatting in `src/lib/schoolFinancePdf.ts`. Query current school's term boundaries from `terms`; use the same selected period consistently for the totals, list, and report. Keep edit/delete/add controls absent for the admin, and enforce mutations again in RLS. Register only the two new roles' routes and navigation entries; make no changes to student Fee Management.

## Project structure and design
- `src/App.tsx`: protected `/bursar/finance` and `/school-admin/finance` routes.
- `src/components/layout/DashboardLayout.tsx`: the two role-specific navigation links.
- `src/pages/dashboard/finance/FinancePage.tsx`: shared responsive page, forms, filters, summary cards, and list.
- `src/lib/schoolFinance.ts` and `src/lib/schoolFinancePdf.ts`: shared ledger utilities and PDF reports.
- `supabase/migrations/20261129_school_finances.sql`: isolated schema, indexes, grants, and RLS.
- `TODO.md`: full acceptance outcomes preserved from the user's specification.

Reuse the established Zamifu portal visual style, component patterns, Tailwind palette, and jsPDF/autoTable dependencies. Give accounting totals clear visual hierarchy, keep mobile layouts readable without horizontal page overflow, and distinguish income from expenditure. PDFs use the school's name, selected month/term, separate transaction breakdowns, totals/net, and generated date.
