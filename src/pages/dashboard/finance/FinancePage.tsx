import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, Download, FileDown, LoaderCircle, Pencil, Plus, Receipt, Trash2, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabaseUntyped } from '@/lib/supabase/client';
import {
  EXPENDITURE_CATEGORIES,
  FINANCE_PAYMENT_METHODS,
  INCOME_SOURCES,
  formatFinanceDate,
  formatFinanceMoney,
  monthRange,
  summarizeFinance,
  type FinanceType,
  type SchoolFinanceRecord,
} from '@/lib/schoolFinance';
import { downloadFinancePdf } from '@/lib/schoolFinancePdf';

type FinanceMode = 'bursar' | 'admin';
type PeriodMode = 'month' | 'term';
type TermOption = { id: string; name: string; start_date: string; end_date: string; academic_year: string; is_current: boolean };
type FormValues = { date: string; category: string; customCategory: string; description: string; amount: string; payment_method: string };
const EMPTY_FORM: FormValues = { date: new Date().toLocaleDateString('en-CA'), category: '', customCategory: '', description: '', amount: '', payment_method: 'cash' };
const LABELS: Record<FinanceType, string> = { income: 'Income', expenditure: 'Expenditure' };
const titleCase = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
const monthCaption = (month: string) => {
  if (!month) return 'Selected month';
  const [year, numericMonth] = month.split('-').map(Number);
  return new Date(year, numericMonth - 1, 1).toLocaleDateString('en-KE', { month: 'long', year: 'numeric' });
};

async function fetchFinanceRange(schoolId: string, start: string, endExclusive: string): Promise<SchoolFinanceRecord[]> {
  const output: SchoolFinanceRecord[] = [];
  const pageSize = 1000;
  let offset = 0;
  while (true) {
    const { data, error } = await supabaseUntyped
      .from('school_finances')
      .select('id,school_id,type,category,description,amount,date,payment_method,created_by,created_at')
      .eq('school_id', schoolId)
      .gte('date', start)
      .lt('date', endExclusive)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    const batch = (data || []) as SchoolFinanceRecord[];
    output.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return output;
}

function previousDate(date: string) {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return previous.toISOString().slice(0, 10);
}

export default function FinancePage({ mode }: { mode: FinanceMode }) {
  const { user, schoolData } = useAuth();
  const canManage = mode === 'bursar' && user?.role === 'bursar';
  const canView = mode === 'admin' && user?.role === 'school_admin';
  const [tab, setTab] = useState<FinanceType>('income');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toLocaleDateString('en-CA').slice(0, 7));
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [rows, setRows] = useState<SchoolFinanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reporting, setReporting] = useState<'month' | 'term' | null>(null);
  const [editing, setEditing] = useState<SchoolFinanceRecord | null>(null);
  const [form, setForm] = useState<FormValues>(EMPTY_FORM);

  useEffect(() => {
    if (!user?.schoolId) return;
    let cancelled = false;
    supabaseUntyped.from('terms')
      .select('id,name,start_date,end_date,academic_year,is_current')
      .eq('school_id', user.schoolId)
      .order('start_date', { ascending: false })
      .then(({ data, error }: { data: TermOption[] | null; error: { message: string } | null }) => {
        if (cancelled) return;
        if (error) {
          console.warn('Unable to load school terms for finance filtering:', error.message);
          return;
        }
        const available = (data || []).filter((term) => term.start_date && term.end_date);
        setTerms(available);
        setSelectedTermId((current) => current || available.find((term) => term.is_current)?.id || available[0]?.id || '');
      })
      .catch((error: unknown) => { if (!cancelled) console.warn('Unable to load school terms:', error); });
    return () => { cancelled = true; };
  }, [user?.schoolId]);

  const activeTerm = useMemo(() => terms.find((term) => term.id === selectedTermId) || null, [terms, selectedTermId]);
  const selectedRange = useMemo(() => {
    if (periodMode === 'month') return monthRange(selectedMonth);
    if (!activeTerm) return null;
    return { start: activeTerm.start_date, endExclusive: new Date(Date.parse(`${activeTerm.end_date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) };
  }, [periodMode, selectedMonth, activeTerm]);
  const currentPeriodLabel = periodMode === 'month'
    ? monthCaption(selectedMonth)
    : activeTerm ? `${activeTerm.name} · ${activeTerm.academic_year}` : 'No school term available';

  const loadRows = useCallback(async () => {
    if (!user?.schoolId || !selectedRange) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const records = await fetchFinanceRange(user.schoolId, selectedRange.start, selectedRange.endExclusive);
      setRows(records);
    } catch (error) {
      console.error('Finance records could not be loaded:', error);
      toast.error('Unable to load finance records. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [user?.schoolId, selectedRange]);

  useEffect(() => { void loadRows(); }, [loadRows]);

  const totals = useMemo(() => summarizeFinance(rows), [rows]);
  const visibleRows = useMemo(() => rows.filter((row) => row.type === tab), [rows, tab]);
  const canExportMonth = Boolean(user?.schoolId && monthRange(selectedMonth));
  const canExportTerm = Boolean(user?.schoolId && activeTerm);

  if (!canManage && !canView) {
    return <div className="mx-auto max-w-4xl rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm"><h1 className="text-lg font-semibold text-slate-900">Finance access unavailable</h1><p className="mt-2 text-sm text-slate-600">This page is available to Bursars and School Admins only.</p></div>;
  }

  const openNew = (type: FinanceType) => {
    setTab(type);
    setEditing(null);
    setForm({ ...EMPTY_FORM, date: new Date().toLocaleDateString('en-CA'), category: type === 'income' ? INCOME_SOURCES[0] : EXPENDITURE_CATEGORIES[0] });
  };

  const openEdit = (record: SchoolFinanceRecord) => {
    setTab(record.type);
    setEditing(record);
    const options = record.type === 'income' ? INCOME_SOURCES : EXPENDITURE_CATEGORIES;
    setForm({ date: record.date.slice(0, 10), category: options.includes(record.category as never) ? record.category : 'Other', customCategory: options.includes(record.category as never) ? '' : record.category, description: record.description, amount: String(record.amount), payment_method: record.payment_method });
  };

  const saveRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || !user?.schoolId || !user.id) return;
    const numericAmount = Number(form.amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error('Enter an amount greater than zero.');
      return;
    }
    const savedCategory = form.category === 'Other' ? form.customCategory.trim() : form.category.trim();
    if (!savedCategory || !form.description.trim() || !form.date) {
      toast.error('Complete each required field before saving.');
      return;
    }
    setSaving(true);
    const payload = {
      type: tab,
      category: savedCategory,
      description: form.description.trim(),
      amount: numericAmount,
      date: form.date,
      payment_method: form.payment_method,
    };
    try {
      const response = editing
        ? await supabaseUntyped.from('school_finances').update(payload).eq('id', editing.id).select('id').maybeSingle()
        : await supabaseUntyped.from('school_finances').insert({ ...payload, school_id: user.schoolId, created_by: user.id }).select('id').maybeSingle();
      if (response.error) throw response.error;
      if (!response.data) throw new Error('The record could not be saved. Check your Bursar access and try again.');
      toast.success(editing ? 'Finance record updated.' : `${LABELS[tab]} record added.`);
      setEditing(null);
      setForm({ ...EMPTY_FORM, category: '' });
      await loadRows();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save the finance record.');
    } finally {
      setSaving(false);
    }
  };

  const deleteRecord = async (record: SchoolFinanceRecord) => {
    if (!canManage || !window.confirm(`Delete this ${record.type} record of ${formatFinanceMoney(record.amount)}? This cannot be undone.`)) return;
    try {
      const { data, error } = await supabaseUntyped.from('school_finances').delete().eq('id', record.id).select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('The record was not deleted. Check your Bursar access and try again.');
      toast.success('Finance record deleted.');
      await loadRows();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to delete the finance record.');
    }
  };

  const exportReport = async (kind: PeriodMode) => {
    if (!user?.schoolId) return;
    let range: { start: string; endExclusive: string } | null = null;
    let title = '';
    let filename = '';
    if (kind === 'month') {
      range = monthRange(selectedMonth);
      title = monthCaption(selectedMonth);
      filename = `zamifu-finance-monthly-${selectedMonth}.pdf`;
    } else if (activeTerm) {
      range = { start: activeTerm.start_date, endExclusive: new Date(Date.parse(`${activeTerm.end_date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) };
      title = `${activeTerm.name} · ${activeTerm.academic_year}`;
      filename = `zamifu-finance-term-${activeTerm.academic_year}-${activeTerm.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
    }
    if (!range) {
      toast.error(kind === 'term' ? 'There is no school term available to report.' : 'Choose a valid month first.');
      return;
    }
    setReporting(kind);
    try {
      const records = await fetchFinanceRange(user.schoolId, range.start, range.endExclusive);
      downloadFinancePdf({ schoolName: schoolData?.name || 'School', periodTitle: title, startDate: range.start, endDate: previousDate(range.endExclusive), records, filename });
      toast.success(`${kind === 'month' ? 'Monthly' : 'Termly'} report downloaded.`);
    } catch (error) {
      console.error('Finance PDF could not be prepared:', error);
      toast.error('Unable to generate the finance PDF. Please try again.');
    } finally {
      setReporting(null);
    }
  };

  const categoryOptions = tab === 'income' ? INCOME_SOURCES : EXPENDITURE_CATEGORIES;
  const pageTitle = mode === 'bursar' ? 'Finance & Accounts' : 'Finance Overview';
  const pageDescription = mode === 'bursar'
    ? 'Record and manage your school’s operating income and expenditure.'
    : 'Monitor school income and expenditure and prepare period reports.';

  return (
    <main className="mx-auto max-w-7xl space-y-6 pb-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium text-blue-700"><Receipt className="h-4 w-4" /> FINANCE &amp; ACCOUNTS</div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{pageTitle}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">{pageDescription}</p>
          <p className="mt-1 text-sm font-medium text-slate-500">{schoolData?.name || 'Your school'} · {currentPeriodLabel}</p>
        </div>
        {canView && <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => void exportReport('month')} disabled={!canExportMonth || reporting !== null} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-blue-300 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50">
            {reporting === 'month' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download Monthly Report
          </button>
          <button type="button" onClick={() => void exportReport('term')} disabled={!canExportTerm || reporting !== null} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
            {reporting === 'term' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} Download Termly Report
          </button>
        </div>}
      </header>

      <section aria-label="Finance totals" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryCard label="Total Income" amount={totals.income} icon={<TrendingUp className="h-5 w-5" />} accent="emerald" />
        <SummaryCard label="Total Expenditure" amount={totals.expenditure} icon={<TrendingDown className="h-5 w-5" />} accent="amber" />
        <SummaryCard label="Net Balance" amount={totals.net} icon={<Wallet className="h-5 w-5" />} accent={totals.net >= 0 ? 'blue' : 'rose'} />
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="inline-flex w-fit rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Finance transaction type">
            {(['income', 'expenditure'] as FinanceType[]).map((type) => (
              <button key={type} type="button" role="tab" aria-selected={tab === type} onClick={() => setTab(type)} className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === type ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                {LABELS[type]}{!loading && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{rows.filter((row) => row.type === type).length}</span>}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm text-slate-600">
              <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="sr-only">Filter transactions by</span>
              <select value={periodMode} onChange={(event) => setPeriodMode(event.target.value as PeriodMode)} className="w-full border-0 bg-transparent py-2 pr-6 text-sm font-medium text-slate-700 outline-none focus:ring-0">
                <option value="month">Month</option><option value="term">Term</option>
              </select>
            </label>
            {periodMode === 'month' ? (
              <input aria-label="Select month" type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
            ) : (
              <select aria-label="Select school term" value={selectedTermId} onChange={(event) => setSelectedTermId(event.target.value)} disabled={!terms.length} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:opacity-50">
                {terms.length ? terms.map((term) => <option key={term.id} value={term.id}>{term.name} · {term.academic_year}</option>) : <option value="">No terms available</option>}
              </select>
            )}
            {canManage && <button type="button" onClick={() => openNew(tab)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800">
              <Plus className="h-4 w-4" /> Add {LABELS[tab]}
            </button>}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-5 py-3 font-semibold">Date</th><th className="px-5 py-3 font-semibold">{tab === 'income' ? 'Source' : 'Category'}</th><th className="px-5 py-3 font-semibold">Description</th><th className="px-5 py-3 font-semibold">Payment Method</th><th className="px-5 py-3 text-right font-semibold">Amount</th>{canManage && <th className="px-5 py-3 text-right font-semibold">Actions</th>}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? <tr><td colSpan={canManage ? 6 : 5} className="px-5 py-14 text-center text-slate-500"><span className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading finance records…</span></td></tr>
                : visibleRows.length === 0 ? <tr><td colSpan={canManage ? 6 : 5} className="px-5 py-14 text-center"><div className="mx-auto flex max-w-sm flex-col items-center"><span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><Receipt className="h-6 w-6" /></span><p className="font-semibold text-slate-800">No {tab} records for this period</p><p className="mt-1 text-sm text-slate-500">{canManage ? `Add the first ${tab} record for ${currentPeriodLabel.toLowerCase()}.` : 'Records will appear here once entered by your Bursar.'}</p></div></td></tr>
                : visibleRows.map((record) => <tr key={record.id} className="transition hover:bg-slate-50/80">
                  <td className="whitespace-nowrap px-5 py-4 text-slate-600">{formatFinanceDate(record.date)}</td>
                  <td className="px-5 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${tab === 'income' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>{record.category}</span></td>
                  <td className="max-w-[320px] px-5 py-4 text-slate-800"><span className="block truncate" title={record.description}>{record.description}</span></td>
                  <td className="whitespace-nowrap px-5 py-4 text-slate-600">{titleCase(record.payment_method)}</td>
                  <td className={`whitespace-nowrap px-5 py-4 text-right font-semibold tabular-nums ${tab === 'income' ? 'text-emerald-800' : 'text-slate-800'}`}>{formatFinanceMoney(record.amount)}</td>
                  {canManage && <td className="whitespace-nowrap px-5 py-4 text-right"><div className="inline-flex items-center gap-1"><button type="button" onClick={() => openEdit(record)} aria-label={`Edit ${record.description}`} className="rounded-lg p-2 text-slate-500 transition hover:bg-blue-50 hover:text-blue-700"><Pencil className="h-4 w-4" /></button><button type="button" onClick={() => void deleteRecord(record)} aria-label={`Delete ${record.description}`} className="rounded-lg p-2 text-slate-500 transition hover:bg-red-50 hover:text-red-700"><Trash2 className="h-4 w-4" /></button></div></td>}
                </tr>)}
            </tbody>
            {!loading && visibleRows.length > 0 && <tfoot className="border-t-2 border-slate-100 bg-slate-50/70"><tr><td colSpan={canManage ? 4 : 4} className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">{tab} subtotal for {currentPeriodLabel}</td><td className="whitespace-nowrap px-5 py-3 text-right font-bold tabular-nums text-slate-900">{formatFinanceMoney(visibleRows.reduce((sum, row) => sum + Number(row.amount || 0), 0))}</td>{canManage && <td />}</tr></tfoot>}
          </table>
        </div>
        <div className="flex flex-col gap-1 border-t border-slate-100 px-5 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>{loading ? 'Updating view…' : `${visibleRows.length.toLocaleString()} ${tab} transaction${visibleRows.length === 1 ? '' : 's'}`}</span>
          {canView && <span>Read-only view · Records are entered and maintained by your school’s Bursar.</span>}
          {canManage && <span>Changes are saved to this school’s finance ledger.</span>}
        </div>
      </section>

      {canManage && (editing || form.category !== '') && <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="finance-form-title" onMouseDown={(event) => { if (event.target === event.currentTarget) setForm({ ...EMPTY_FORM, category: '' }); setEditing(null); }}>
        <form onSubmit={saveRecord} className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" onMouseDown={(event) => event.stopPropagation()}>
          <div className="mb-6 flex items-start justify-between gap-4">
            <div><span className="inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">{editing ? 'EDIT RECORD' : 'NEW RECORD'}</span><h2 id="finance-form-title" className="mt-2 text-xl font-bold text-slate-900">{editing ? 'Edit' : 'Add'} {LABELS[tab]}</h2><p className="mt-1 text-sm text-slate-500">This entry is stored in the school’s operating ledger.</p></div>
            <button type="button" onClick={() => { setEditing(null); setForm({ ...EMPTY_FORM, category: '' }); }} aria-label="Close form" className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">Date<input required type="date" value={form.date} onChange={(event) => setForm((previous) => ({ ...previous, date: event.target.value }))} className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" /></label>
            <label className="text-sm font-medium text-slate-700">{tab === 'income' ? 'Source' : 'Category'}<select required value={form.category} onChange={(event) => setForm((previous) => ({ ...previous, category: event.target.value, customCategory: event.target.value === 'Other' ? previous.customCategory : '' }))} className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100">{categoryOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select>{form.category === 'Other' && <input required maxLength={100} value={form.customCategory} onChange={(event) => setForm((previous) => ({ ...previous, customCategory: event.target.value }))} placeholder={tab === 'income' ? 'e.g. Church Donation' : 'e.g. Water Bill'} className="mt-2 block min-h-11 w-full rounded-xl border border-blue-200 px-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" aria-label={`Custom ${tab === 'income' ? 'income source' : 'expenditure category'}`} />}</label>
            <label className="text-sm font-medium text-slate-700 sm:col-span-2">Description<input required maxLength={240} value={form.description} onChange={(event) => setForm((previous) => ({ ...previous, description: event.target.value }))} placeholder={tab === 'income' ? 'What was received?' : 'What was purchased or paid for?'} className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" /></label>
            <label className="text-sm font-medium text-slate-700">Amount (KES)<input required type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm((previous) => ({ ...previous, amount: event.target.value }))} placeholder="0.00" className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" /></label>
            <label className="text-sm font-medium text-slate-700">Payment Method<select required value={form.payment_method} onChange={(event) => setForm((previous) => ({ ...previous, payment_method: event.target.value }))} className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100">{FINANCE_PAYMENT_METHODS.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}</select></label>
          </div>
          <div className="mt-7 flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => { setEditing(null); setForm({ ...EMPTY_FORM, category: '' }); }} className="min-h-11 rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={saving} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">{saving && <LoaderCircle className="h-4 w-4 animate-spin" />}{editing ? 'Save Changes' : `Add ${LABELS[tab]}`}</button>
          </div>
        </form>
      </div>}
    </main>
  );
}

function SummaryCard({ label, amount, icon, accent }: { label: string; amount: number; icon: React.ReactNode; accent: 'emerald' | 'amber' | 'blue' | 'rose' }) {
  const tones = {
    emerald: { icon: 'bg-emerald-50 text-emerald-700', border: 'border-emerald-100', value: 'text-emerald-800' },
    amber: { icon: 'bg-amber-50 text-amber-700', border: 'border-amber-100', value: 'text-amber-800' },
    blue: { icon: 'bg-blue-50 text-blue-700', border: 'border-blue-100', value: 'text-blue-800' },
    rose: { icon: 'bg-rose-50 text-rose-700', border: 'border-rose-100', value: 'text-rose-800' },
  }[accent];
  return <article className={`rounded-2xl border ${tones.border} bg-white p-5 shadow-sm sm:p-6`}><div className="flex items-start justify-between gap-4"><div><p className="text-sm font-medium text-slate-600">{label}</p><p className={`mt-2 text-2xl font-bold tracking-tight tabular-nums sm:text-3xl ${tones.value}`}>{formatFinanceMoney(amount)}</p></div><span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${tones.icon}`}>{icon}</span></div></article>;
}
