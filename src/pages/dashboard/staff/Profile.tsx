import { User } from 'lucide-react';
import { Link } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';
import { STAFF_ROLE_LABELS } from '@/lib/staffAttendance';
import AttendanceSecurityEnrollment from '@/components/staff/AttendanceSecurityEnrollment';

export default function StaffProfile() {
  const { user } = useAuth();
  return (
    <div className="max-w-2xl space-y-6">
      <div><h1 className="text-2xl font-bold text-[#111111]">My Profile</h1><p className="text-sm text-[#666666]">Your account information and secure staff attendance enrollment</p></div>
      <AttendanceSecurityEnrollment />
      <section className="rounded-2xl bg-white p-6 shadow-[4px_4px_0px_0px_rgba(0,0,0,0.08)]">
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-[#111111]"><User className="h-5 w-5 text-blue-600" /> Account Information</h2>
        <dl className="space-y-3">
          <div className="flex flex-wrap gap-3 rounded-xl bg-gray-50 p-3"><dt className="w-28 text-sm text-gray-500">Name</dt><dd className="text-sm font-medium text-[#111111]">{user?.firstName} {user?.lastName}</dd></div>
          <div className="flex flex-wrap gap-3 rounded-xl bg-gray-50 p-3"><dt className="w-28 text-sm text-gray-500">Email</dt><dd className="break-all text-sm font-medium text-[#111111]">{user?.email}</dd></div>
          <div className="flex flex-wrap gap-3 rounded-xl bg-gray-50 p-3"><dt className="w-28 text-sm text-gray-500">Role</dt><dd className="text-sm font-medium text-blue-600">{STAFF_ROLE_LABELS[user?.role || ''] || user?.role}</dd></div>
        </dl>
      </section>
      <Link to="/staff/attendance" className="inline-block text-sm font-bold text-blue-600 hover:underline">My attendance history →</Link>
    </div>
  );
}
