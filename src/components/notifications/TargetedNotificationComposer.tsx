import { useEffect, useMemo, useState } from 'react';
import { Bell, LoaderCircle, Send, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabaseUntyped } from '@/lib/supabase/client';

type Mode = 'school-admin' | 'reseller';
type Audience = 'all_staff' | 'specific_staff' | 'specific_individuals' | 'class_parents' | 'all_parents' | 'class_students' | 'all_students' | 'selected_groups' | 'admins_only' | 'teachers_only' | 'dos_only' | 'bursars_only' | 'librarians_only' | 'store_keepers_only' | 'parents_only' | 'students_only';
type School = { id: string; name: string };
type SchoolClass = { id: string; name: string; stream?: string | null; stream_name?: string | null };
type StaffMember = { id: string; name: string; role: string };
const ALL_SCHOOLS_ID = '__all_schools__';

const ADMIN_GROUPS: Array<{ id: Audience; label: string }> = [
  { id: 'all_staff', label: 'All Staff' },
  { id: 'specific_staff', label: 'Specific Staff' },
  { id: 'specific_individuals', label: 'Specific Individuals' },
  { id: 'class_parents', label: 'Parents for a Specific Class' },
  { id: 'all_parents', label: 'All Parents' },
  { id: 'class_students', label: 'Students for a Specific Class' },
  { id: 'all_students', label: 'All Students' },
];
const RESELLER_GROUPS: Array<{ id: Audience; label: string }> = [
  { id: 'selected_groups', label: 'Multiple role groups' },
  { id: 'specific_individuals', label: 'Specific Individuals' },
  { id: 'all_staff', label: 'All Staff' },
  { id: 'admins_only', label: 'School Admins' },
  { id: 'teachers_only', label: 'Teachers Only' },
  { id: 'dos_only', label: 'Dean of Studies (DoS)' },
  { id: 'bursars_only', label: 'Bursars Only' },
  { id: 'librarians_only', label: 'Librarians Only' },
  { id: 'store_keepers_only', label: 'Store Keepers Only' },
  { id: 'parents_only', label: 'Parents Only' },
  { id: 'students_only', label: 'Students Only' },
];
const RESELLER_ROLE_GROUPS = [
  { id: 'admins_only', label: 'All School Admins' }, { id: 'teachers_only', label: 'All Teachers' },
  { id: 'dos_only', label: 'All Deans of Studies' }, { id: 'bursars_only', label: 'All Bursars' },
  { id: 'librarians_only', label: 'All Librarians' }, { id: 'store_keepers_only', label: 'All Store Keepers' },
  { id: 'parents_only', label: 'All Parents' }, { id: 'students_only', label: 'All Students' },
] as const;

async function requestError(error: any) {
  if (error?.context instanceof Response) {
    try {
      const body = await error.context.clone().json();
      if (body?.error) return String(body.error);
    } catch { /* retain the library message */ }
  }
  return error?.message || 'The notification could not be sent.';
}

export default function TargetedNotificationComposer({ mode }: { mode: Mode }) {
  const { user } = useAuth();
  const [schools, setSchools] = useState<School[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [individuals, setIndividuals] = useState<StaffMember[]>([]);
  const [schoolId, setSchoolId] = useState('');
  const [audience, setAudience] = useState<Audience>('all_staff');
  const [classId, setClassId] = useState('');
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [staffFilter, setStaffFilter] = useState('');
  const [individualIds, setIndividualIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [individualLoading, setIndividualLoading] = useState(false);
  const [lastResult, setLastResult] = useState<{ count: number; pushSent: number; pushFailed: number; pushAttempted: number; warning: string | null } | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    void (async () => {
      setLoading(true);
      const { data, error } = await supabaseUntyped.functions.invoke('notification-center', { body: { action: 'options' } });
      if (!active) return;
      if (error || data?.error) {
        toast.error(data?.error || await requestError(error));
      } else {
        const nextSchools = (data?.schools || []) as School[];
        setSchools(nextSchools);
        setClasses((data?.classes || []) as SchoolClass[]);
        setStaff((data?.staff || []) as StaffMember[]);
        setIndividuals((data?.individuals || []) as StaffMember[]);
        if (mode === 'school-admin' && user.schoolId) setSchoolId(user.schoolId);
        else if (nextSchools.length === 1) setSchoolId(nextSchools[0].id);
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, [mode, user?.id, user?.schoolId]);

  useEffect(() => {
    if (mode !== 'reseller') return;
    let active = true;
    setIndividuals([]);
    setIndividualIds([]);
    if (!schoolId || schoolId === ALL_SCHOOLS_ID || audience !== 'specific_individuals') {
      setIndividualLoading(false);
      return;
    }
    setIndividualLoading(true);
    void (async () => {
      try {
        const { data, error } = await supabaseUntyped.functions.invoke('notification-center', { body: { action: 'options', school_id: schoolId } });
        if (!active) return;
        if (error || data?.error) toast.error(data?.error || await requestError(error));
        else setIndividuals(data?.individuals || []);
      } finally { if (active) setIndividualLoading(false); }
    })();
    return () => { active = false; };
  }, [mode, user?.id, schoolId, audience]);

  const groups = mode === 'reseller' ? RESELLER_GROUPS : ADMIN_GROUPS;
  const needsClass = audience === 'class_parents' || audience === 'class_students';
  const visibleStaff = useMemo(() => {
    const query = staffFilter.trim().toLowerCase();
    return staff.filter((person) => !query || `${person.name} ${person.role}`.toLowerCase().includes(query));
  }, [staff, staffFilter]);
  const selectedStaffCount = selectedStaffIds.filter((id) => staff.some((person) => person.id === id)).length;
  const selectedIndividualCount = individualIds.filter((id) => individuals.some((person) => person.id === id)).length;
  const visibleIndividuals = individuals.filter((person) => `${person.name} ${person.role}`.toLowerCase().includes(staffFilter.trim().toLowerCase()));

  const resetAudienceFields = (next: Audience) => {
    setAudience(next);
    setClassId('');
    setSelectedStaffIds([]);
    setSelectedGroupIds([]);
    setIndividualIds([]);
    setStaffFilter('');
    setLastResult(null);
  };

  const send = async () => {
    if (mode === 'reseller' && !schoolId) { toast.error('Choose a school or All schools.'); return; }
    if (mode === 'reseller' && audience === 'specific_individuals' && schoolId === ALL_SCHOOLS_ID) { toast.error('Choose a single school for individual recipients.'); return; }
    if (needsClass && !classId) { toast.error('Choose a class.'); return; }
    if (audience === 'specific_staff' && selectedStaffCount === 0) { toast.error('Select at least one staff member.'); return; }
    if (audience === 'specific_individuals' && selectedIndividualCount === 0) { toast.error('Select at least one individual.'); return; }
    if (audience === 'selected_groups' && selectedGroupIds.length === 0) { toast.error('Select at least one role group.'); return; }
    if (!message.trim()) { toast.error('Enter a message.'); return; }
    setSending(true);
    try {
      const { data, error } = await supabaseUntyped.functions.invoke('notification-center', {
        body: {
          action: 'send_targeted',
          school_id: mode === 'school-admin' ? user?.schoolId : schoolId,
          audience,
          class_id: needsClass ? classId : null,
          user_ids: audience === 'specific_staff' ? selectedStaffIds : audience === 'specific_individuals' ? individualIds : audience === 'selected_groups' ? selectedGroupIds : undefined,
          title: title.trim() || undefined,
          message: message.trim(),
        },
      });
      if (error) throw new Error(await requestError(error));
      if (data?.error) throw new Error(String(data.error));
      const result = {
        count: Number(data?.notifications_created || 0),
        pushSent: Number(data?.push?.sent || 0),
        pushFailed: Number(data?.push?.failed || 0),
        pushAttempted: Number(data?.push?.attempted || 0),
        warning: data?.push?.warning ? String(data.push.warning) : null,
      };
      setLastResult(result);
      setMessage('');
      setTitle('');
      toast.success(`Notification saved for ${result.count} recipient${result.count === 1 ? '' : 's'}.`);
    } catch (error: any) {
      toast.error(error?.message || 'The notification could not be sent.');
    } finally {
      setSending(false);
    }
  };

  const selectedSchoolName = schoolId === ALL_SCHOOLS_ID ? 'all schools' : schools.find((school) => school.id === schoolId)?.name || 'selected school';

  return (
    <section className="space-y-5 rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-blue-50 p-2 text-blue-700"><Bell className="h-5 w-5" /></span>
        <div><h2 className="text-lg font-bold text-slate-900">Portal notifications</h2><p className="mt-1 text-sm text-slate-500">Create an in-app message and send Web Push to recipients who enabled it.</p></div>
      </div>

      {loading ? <div className="flex items-center gap-2 py-5 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin" /> Loading authorized audiences…</div> : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {mode === 'reseller' && (
              <label className="block text-sm font-semibold text-slate-700">School
                <select value={schoolId} onChange={(event) => { setSchoolId(event.target.value); setLastResult(null); }} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal">
                  <option value="">Choose a school…</option>
                  <option value={ALL_SCHOOLS_ID}>All schools</option>
                  {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
                </select>
              </label>
            )}
            {mode === 'school-admin' && <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">Sending within <strong className="text-slate-800">{schools[0]?.name || 'your school'}</strong></div>}
            <label className="block text-sm font-semibold text-slate-700">Target role / group
              <select value={audience} onChange={(event) => resetAudienceFields(event.target.value as Audience)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal">
                {groups.map((group) => <option key={group.id} value={group.id}>{group.label}</option>)}
              </select>
            </label>
          </div>

          {mode === 'reseller' && audience === 'selected_groups' && <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-3">
            {RESELLER_ROLE_GROUPS.map((group) => <label key={group.id} className="flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm text-slate-700 shadow-sm">
              <input type="checkbox" checked={selectedGroupIds.includes(group.id)} onChange={() => setSelectedGroupIds((current) => current.includes(group.id) ? current.filter((id) => id !== group.id) : [...current, group.id])} />
              <span>{group.label}</span>
            </label>)}
          </div>}

          {needsClass && <label className="block text-sm font-semibold text-slate-700">Class
            <select value={classId} onChange={(event) => setClassId(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal">
              <option value="">Choose a class…</option>
              {classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}{schoolClass.stream_name || schoolClass.stream ? ` · ${schoolClass.stream_name || schoolClass.stream}` : ''}</option>)}
            </select>
          </label>}

          {audience === 'specific_individuals' && (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <input value={staffFilter} onChange={(event) => setStaffFilter(event.target.value)} placeholder="Filter recipients by name or role" className="w-full border-b border-slate-100 px-3 py-2.5 text-sm" />
              <div className="max-h-56 overflow-y-auto">
                {individualLoading ? <p className="px-3 py-4 text-sm text-slate-500">Loading authorized recipients…</p> : visibleIndividuals.length ? visibleIndividuals.map((person) => <label key={person.id} className="flex items-center gap-3 border-b border-slate-100 px-3 py-2.5 text-sm"><input type="checkbox" checked={individualIds.includes(person.id)} onChange={() => setIndividualIds((ids) => ids.includes(person.id) ? ids.filter((id) => id !== person.id) : [...ids, person.id])} /><span className="flex-1">{person.name}</span><span className="text-xs capitalize text-slate-500">{person.role.replaceAll('_', ' ')}</span></label>) : <p className="px-3 py-4 text-sm text-slate-500">{mode === 'reseller' && (!schoolId || schoolId === ALL_SCHOOLS_ID) ? 'Choose a single school to select individual recipients.' : 'No active recipients match your filter.'}</p>}
              </div>
            </div>
          )}

          {audience === 'specific_staff' && mode === 'school-admin' && (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2.5">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700"><Users size={16} /> Select staff members</span>
                <span className="text-xs text-slate-500">{selectedStaffCount} selected</span>
              </div>
              <input value={staffFilter} onChange={(event) => setStaffFilter(event.target.value)} placeholder="Filter staff by name or role" className="w-full border-b border-slate-100 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500" />
              <div className="max-h-48 overflow-y-auto">
                {visibleStaff.length ? visibleStaff.map((person) => (
                  <label key={person.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-50 px-3 py-2.5 last:border-0 hover:bg-slate-50">
                    <input type="checkbox" checked={selectedStaffIds.includes(person.id)} onChange={() => setSelectedStaffIds((current) => current.includes(person.id) ? current.filter((id) => id !== person.id) : [...current, person.id])} />
                    <span className="flex-1 text-sm text-slate-800">{person.name}</span><span className="text-xs capitalize text-slate-500">{person.role.replaceAll('_', ' ')}</span>
                  </label>
                )) : <p className="px-3 py-5 text-sm text-slate-500">No active staff found.</p>}
              </div>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block text-sm font-semibold text-slate-700">Title <span className="font-normal text-slate-400">(optional)</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder={`Message from ${mode === 'reseller' ? 'Zamifu' : 'your school'}`} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal" />
            </label>
            <div className="flex items-end text-xs text-slate-500">Audience: <strong className="ml-1 text-slate-700">{groups.find((group) => group.id === audience)?.label}</strong>{mode === 'reseller' && schoolId && <span className="ml-1">· {selectedSchoolName}</span>}</div>
          </div>
          <label className="block text-sm font-semibold text-slate-700">Message
            <textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={1800} rows={4} placeholder="Write the message recipients should see…" className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal" />
          </label>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-slate-500">{message.length}/1800 characters · {audience === 'specific_staff' ? `${selectedStaffCount} selected` : audience === 'selected_groups' ? `${selectedGroupIds.length} role groups selected` : needsClass ? (classes.find((item) => item.id === classId)?.name || 'Select a class') : 'Active accounts in this group'}</span>
            <button type="button" onClick={() => void send()} disabled={sending || (mode === 'reseller' && !schoolId) || (needsClass && !classId) || (audience === 'specific_staff' && !selectedStaffCount) || (audience === 'specific_individuals' && !selectedIndividualCount) || (audience === 'selected_groups' && !selectedGroupIds.length)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
              {sending ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />} Send portal notification
            </button>
          </div>
          {lastResult && <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"><strong>Notification saved for {lastResult.count} recipients.</strong><p className="mt-1">{lastResult.pushAttempted ? `${lastResult.pushSent} of ${lastResult.pushAttempted} device pushes accepted by the push service${lastResult.pushFailed ? ` · ${lastResult.pushFailed} failed` : ''}.` : 'No saved device subscriptions were available for these recipients.'} Recipients can still read their saved inbox message.</p>{lastResult.warning && <p role="alert" className="mt-2 text-amber-800">{lastResult.warning}</p>}</div>}
        </>
      )}
    </section>
  );
}
