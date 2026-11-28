import { useState, useEffect } from 'react';
import { supabaseUntyped } from '@/lib/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { ClipboardList, Check, X, Loader2, Save, Printer, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { formatClassStream } from '@/lib/class-label';

export default function TeacherAttendance() {
  const { user } = useAuth();
  const [classes, setClasses] = useState<any[]>([]);
  const [teacherRecordId, setTeacherRecordId] = useState<string | null>(null);
  const [students, setStudents] = useState<any[]>([]);
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [attendance, setAttendance] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetchClasses();
  }, [user?.id, user?.schoolId]);

  useEffect(() => {
    if (selectedClass) fetchStudents(selectedClass);
  }, [selectedClass, selectedDate]);

  const fetchClasses = async () => {
    const schoolId = user?.schoolId;
    if (!schoolId || !user?.id) return;
    const { data: teacher } = await supabaseUntyped
      .from('teachers')
      .select('id, assigned_class_id, is_class_teacher')
      .eq('profile_id', user.id)
      .eq('school_id', schoolId)
      .maybeSingle();
    setTeacherRecordId(teacher?.id || null);

    const { data: schoolClasses } = await supabaseUntyped
      .from('classes')
      .select('id, name, stream, stream_name, class_teacher_id, is_active')
      .eq('school_id', schoolId)
      .eq('is_active', true)
      .order('name');
    const allowedClasses = (schoolClasses || []).filter((classRow: any) => (
      classRow.class_teacher_id === user.id || (teacher?.is_class_teacher === true && classRow.id === teacher?.assigned_class_id)
    ));
    setClasses(allowedClasses);
  };

  const fetchStudents = async (classId: string) => {
    setLoading(true);
    const { data } = await supabaseUntyped.from('students').select('id, first_name, last_name, admission_number')
      .eq('class_id', classId).eq('is_active', true);
    setStudents(data || []);
    // Check existing attendance
    const { data: existing } = await supabaseUntyped.from('attendance').select('*')
      .eq('class_id', classId).eq('date', selectedDate);
    const map: Record<string, string> = {};
    existing?.forEach(a => { map[a.student_id] = a.status; });
    setAttendance(map);
    setLoading(false);
  };

  const handleClassChange = (classId: string) => {
    setSelectedClass(classId);
    setSaved(false);
    if (!classId) {
      setStudents([]);
      setAttendance({});
    }
  };

  const toggleStatus = (studentId: string, status: string) => {
    setAttendance(prev => ({ ...prev, [studentId]: prev[studentId] === status ? '' : status }));
    setSaved(false);
  };

  const handleSave = async () => {
    if (!selectedClass || !teacherRecordId || !user?.schoolId) {
      toast.error('Only the assigned class teacher can save learner attendance.');
      return;
    }
    setSaving(true);
    const records = Object.entries(attendance).filter(([_, status]) => status).map(([studentId, status]) => ({
      school_id: user.schoolId,
      student_id: studentId,
      class_id: selectedClass,
      teacher_id: teacherRecordId,
      date: selectedDate,
      status,
    }));
    
    // Delete existing for this date/class
    await supabaseUntyped.from('attendance').delete().eq('class_id', selectedClass).eq('date', selectedDate);
    
    if (records.length > 0) {
      const { error } = await supabaseUntyped.from('attendance').insert(records);
      if (!error) {
        setSaved(true);
        toast.success(`Attendance saved for ${records.length} students!`);
      } else {
        toast.error('Failed to save attendance: ' + error.message);
      }
    } else {
      toast.info('No attendance marked. Please mark at least one student.');
    }
    setSaving(false);
  };

  const statusConfig = [
    { key: 'present', label: 'Present', color: 'bg-green-500', icon: <Check className="w-3 h-3" /> },
    { key: 'absent', label: 'Absent', color: 'bg-red-500', icon: <X className="w-3 h-3" /> },
    { key: 'late', label: 'Late', color: 'bg-yellow-500', icon: <ClipboardList className="w-3 h-3" /> },
    { key: 'excused', label: 'Excused', color: 'bg-blue-500', icon: <ClipboardList className="w-3 h-3" /> },
  ];

  // Calculate attendance summary
  const summary = {
    present: students.filter(s => attendance[s.id] === 'present').length,
    absent: students.filter(s => attendance[s.id] === 'absent').length,
    late: students.filter(s => attendance[s.id] === 'late').length,
    excused: students.filter(s => attendance[s.id] === 'excused').length,
    unmarked: students.filter(s => !attendance[s.id]).length,
  };
  const markedCount = summary.present + summary.absent + summary.late + summary.excused;

  const handlePrint = () => {
    const className = classes.find(c => c.id === selectedClass)?.name || 'Unknown';
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Attendance Report - ${className}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 20px; }
          h1 { font-size: 18px; margin-bottom: 5px; }
          .meta { font-size: 12px; color: #666; margin-bottom: 15px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
          th { background: #f5f5f5; font-weight: bold; }
          .present { color: green; font-weight: bold; }
          .absent { color: red; font-weight: bold; }
          .late { color: orange; font-weight: bold; }
          .excused { color: blue; font-weight: bold; }
          .summary { margin-top: 15px; padding: 10px; background: #f9f9f9; border-radius: 5px; font-size: 12px; }
          @media print { .no-print { display: none; } }
        </style>
      </head>
      <body>
        <h1>Attendance Report</h1>
        <div class="meta">
          <strong>Class:</strong> ${className} | 
          <strong>Date:</strong> ${selectedDate} | 
          <strong>Total Students:</strong> ${students.length}
        </div>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Admission #</th>
              <th>Student Name</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${students.map((s, i) => {
              const status = attendance[s.id] || 'Not Marked';
              const statusClass = attendance[s.id] || '';
              return `<tr>
                <td>${i + 1}</td>
                <td>${s.admission_number || '-'}</td>
                <td>${s.first_name} ${s.last_name}</td>
                <td class="${statusClass}">${status.charAt(0).toUpperCase() + status.slice(1)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
        <div class="summary">
          <strong>Summary:</strong> 
          Present: ${summary.present} | 
          Absent: ${summary.absent} | 
          Late: ${summary.late} | 
          Excused: ${summary.excused} | 
          Unmarked: ${summary.unmarked}
        </div>
        <div class="no-print" style="margin-top: 20px; text-align: center;">
          <button onclick="window.print()" style="padding: 10px 20px; font-size: 14px; cursor: pointer;">Print Report</button>
        </div>
      </body>
      </html>
    `;
    printWindow.document.write(html);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Student Attendance</h1>
          <p className="text-sm text-[#666666]">Take attendance only for the class assigned to you</p>
        </div>
        {selectedClass && students.length > 0 && (
          <button
            onClick={handlePrint}
            className="flex items-center gap-2 bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors"
          >
            <Printer className="w-4 h-4" /> Print Report
          </button>
        )}
      </div>
      
      <div className="bg-white rounded-2xl p-6 shadow-[4px_4px_0px_0px_rgba(0,0,0,0.08)]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <select value={selectedClass} onChange={e => handleClassChange(e.target.value)} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB] bg-white">
            <option value="">Select Your Class</option>
            {classes.map(c => <option key={c.id} value={c.id}>{formatClassStream(c)}</option>)}
          </select>
          <input type="date" value={selectedDate} onChange={e => { setSelectedDate(e.target.value); setSaved(false); }} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]" />
        </div>

        {selectedClass && (
          <>
            {loading ? <div className="text-center py-8 text-sm text-[#666666]">Loading students...</div> :
             students.length === 0 ? <div className="text-center py-8 text-sm text-[#666666]">No students in this class</div> :
             <div className="space-y-3">
               {students.map(s => (
                 <div key={s.id} className="flex flex-col gap-3 p-3 bg-gray-50 rounded-xl sm:flex-row sm:items-center sm:justify-between">
                   <div className="flex min-w-0 items-center gap-3">
                     <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 text-xs font-bold">{s.first_name[0]}{s.last_name[0]}</div>
                     <div><span className="text-sm font-medium">{s.first_name} {s.last_name}</span><br/><span className="text-xs text-[#666666]">{s.admission_number}</span></div>
                   </div>
                   <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-end">
                     {statusConfig.map(st => (
                       <button key={st.key} onClick={() => toggleStatus(s.id, st.key)}
                         className={`flex min-h-10 w-full items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-all sm:min-h-0 sm:w-auto sm:px-3 sm:py-1.5 ${attendance[s.id] === st.key ? `${st.color} text-white` : 'bg-white text-gray-400 hover:bg-gray-100'}`}>
                         {st.icon} {st.label}
                       </button>
                     ))}
                   </div>
                 </div>
               ))}
             </div>
            }
            {/* Attendance Summary */}
            {students.length > 0 && (
              <div className="mt-4 p-4 bg-gray-50 rounded-xl border border-gray-100">
                <div className="flex items-center gap-2 mb-2">
                  <FileText className="w-4 h-4 text-gray-500" />
                  <span className="text-sm font-semibold text-gray-700">Attendance Summary</span>
                  <span className="text-xs text-gray-400">({markedCount}/{students.length} marked)</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div className="text-center p-2 bg-white rounded-lg">
                    <div className="text-lg font-bold text-green-600">{summary.present}</div>
                    <div className="text-xs text-gray-500">Present</div>
                  </div>
                  <div className="text-center p-2 bg-white rounded-lg">
                    <div className="text-lg font-bold text-red-600">{summary.absent}</div>
                    <div className="text-xs text-gray-500">Absent</div>
                  </div>
                  <div className="text-center p-2 bg-white rounded-lg">
                    <div className="text-lg font-bold text-yellow-600">{summary.late}</div>
                    <div className="text-xs text-gray-500">Late</div>
                  </div>
                  <div className="text-center p-2 bg-white rounded-lg">
                    <div className="text-lg font-bold text-blue-600">{summary.excused}</div>
                    <div className="text-xs text-gray-500">Excused</div>
                  </div>
                  <div className="text-center p-2 bg-white rounded-lg">
                    <div className="text-lg font-bold text-gray-600">{summary.unmarked}</div>
                    <div className="text-xs text-gray-500">Unmarked</div>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-4 flex items-center gap-3">
              <button onClick={handleSave} disabled={saving || students.length === 0} className="bg-[#2563EB] text-white px-6 py-2.5 rounded-xl text-sm font-medium hover:bg-[#1d4ed8] disabled:opacity-50 flex items-center gap-2">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save Attendance
              </button>
              {saved && <span className="text-sm text-green-600 font-medium">Saved!</span>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
