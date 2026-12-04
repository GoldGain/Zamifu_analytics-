import { Fragment, useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import ExamGeneratorRedirectModal from '@/components/ExamGeneratorRedirectModal';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase/client';
import { SUPPORT_WHATSAPP_URL } from '@/lib/support';
import PWAInstallButton from '@/components/PWAInstallButton';
import NotificationBell from '@/components/notifications/NotificationBell';
import PhotoZoomModal from '@/components/PhotoZoomModal';
import ImpersonationBanner from '@/components/ImpersonationBanner';
import {
  GraduationCap,
  LayoutDashboard,
  Users,
  BookOpen,
  Library,
  FileText,
  FilePlus2,
  Bell,
  Settings,
  LogOut,
  Menu,
  X,
  Eye,
  School,
  UserCheck,
  CreditCard,
  BarChart3,
  MessageSquare,
  Bot,
  Send,
  Home,
  Upload,
  ClipboardList,
  Award,
  Clock,
  Download,
  Palette,
  Sparkles,
  DollarSign,
  Building2,
  Calendar,
  Zap,
  Brain,
  User,
  RefreshCw,
  FileSpreadsheet,
  Shield,
  WalletCards,
  Trash2,
  Activity,
  Package,
  Gift,
  ExternalLink,
  MapPin,
} from 'lucide-react';

interface NavItem {
  label: string;
  icon: React.ReactNode;
  path: string;
  /** Section header this item sits under. Roles without groups stay flat. */
  group?: string;
  children?: { label: string; path: string }[];
}

/** Sidebar entry with a section header. */
const nav = (group: string, label: string, icon: React.ReactNode, path: string): NavItem => ({
  group, label, icon, path,
});

const navConfig: Record<string, NavItem[]> = {
  'master-super-admin': [
    { label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />, path: '/master-admin' },
    { label: 'Resellers', icon: <Building2 className="w-5 h-5" />, path: '/master-admin/resellers' },
    { label: 'All Schools', icon: <School className="w-5 h-5" />, path: '/master-admin/schools' },
    { label: 'All Learners', icon: <Users className="w-5 h-5" />, path: '/master-admin/students' },
    { label: 'All Payments', icon: <DollarSign className="w-5 h-5" />, path: '/master-admin/payments' },
    { label: 'Platform Settings', icon: <Settings className="w-5 h-5" />, path: '/master-admin/settings' },
    { label: 'Support Access', icon: <Shield className="w-5 h-5" />, path: '/master-admin/impersonation' },
  ],
  'reseller-super-admin': [
    { label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />, path: '/reseller-admin' },
    { label: 'My Schools', icon: <School className="w-5 h-5" />, path: '/reseller-admin/schools' },
    { label: 'Learners', icon: <Users className="w-5 h-5" />, path: '/reseller-admin/students' },
    { label: 'School Admins', icon: <UserCheck className="w-5 h-5" />, path: '/reseller-admin/school-admins' },
    { label: 'Communicate', icon: <MessageSquare className="w-5 h-5" />, path: '/reseller-admin/communicate' },
    { label: 'SMS Usage', icon: <MessageSquare className="w-5 h-5" />, path: '/reseller-admin/sms-usage' },
    { label: 'Payments', icon: <DollarSign className="w-5 h-5" />, path: '/reseller-admin/payments' },
    { label: 'Pricing', icon: <CreditCard className="w-5 h-5" />, path: '/reseller-admin/pricing' },
    { label: 'Access Control', icon: <Shield className="w-5 h-5" />, path: '/reseller-admin/access-control' },
    { label: 'School Subscriptions', icon: <Shield className="w-5 h-5" />, path: '/reseller-admin/subscriptions' },
    { label: 'Referral Payouts', icon: <Gift className="w-5 h-5" />, path: '/reseller-admin/referral-payouts' },
    { label: 'Change Password', icon: <Settings className="w-5 h-5" />, path: '/reseller-admin/change-password' },
  ],
  'super-admin': [
    { label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />, path: '/super-admin' },
    { label: 'Schools', icon: <School className="w-5 h-5" />, path: '/super-admin/schools' },
    { label: 'Analytics', icon: <BarChart3 className="w-5 h-5" />, path: '/super-admin/analytics' },
    { label: 'Settings', icon: <Settings className="w-5 h-5" />, path: '/super-admin/settings' },
  ],
  'school-admin': [
    nav('Overview', 'Dashboard', <LayoutDashboard className="w-5 h-5" />, '/school-admin/dashboard'),

    nav('Learners', 'Learners', <Users className="w-5 h-5" />, '/school-admin/students'),
    nav('Learners', 'Class List', <FileSpreadsheet className="w-5 h-5" />, '/school-admin/class-list'),
    nav('Learners', 'Bulk Student Upload', <FileSpreadsheet className="w-5 h-5" />, '/school-admin/students/bulk-import'),
    nav('Learners', 'Student Attendance', <ClipboardList className="w-5 h-5" />, '/school-admin/attendance'),
    nav('Learners', 'Promote Grade', <GraduationCap className="w-5 h-5" />, '/school-admin/promote-class'),
    nav('Learners', 'Promote Next Term', <GraduationCap className="w-5 h-5" />, '/school-admin/promote-next-term'),
    nav('Learners', 'Graduated Students', <GraduationCap className="w-5 h-5" />, '/school-admin/graduated-students'),
    nav('Learners', 'Leaving Certificate', <FileText className="w-5 h-5" />, '/school-admin/leaving-certificate'),
    nav('Learners', 'Recycle Bin', <Trash2 className="w-5 h-5" />, '/school-admin/recycle-bin'),

    nav('Results & Assessments', 'Results', <FileText className="w-5 h-5" />, '/school-admin/results'),
    nav('Results & Assessments', 'Upload Results', <Upload className="w-5 h-5" />, '/school-admin/upload-results'),
    nav('Results & Assessments', 'Combine Exams', <FilePlus2 className="w-5 h-5" />, '/school-admin/combine-exams'),
    nav('Results & Assessments', 'Assessments', <BookOpen className="w-5 h-5" />, '/school-admin/assessments'),
    nav('Results & Assessments', 'Assessment Progress', <BarChart3 className="w-5 h-5" />, '/school-admin/assessment-progress'),
    nav('Results & Assessments', 'Curriculum Tracker', <Brain className="w-5 h-5" />, '/school-admin/curriculum-tracker'),
    nav('Results & Assessments', 'Exam Generator', <FileText className="w-5 h-5" />, '/school-admin/exam-generator'),

    nav('Classes & Timetable', 'Grades', <School className="w-5 h-5" />, '/school-admin/classes'),
    nav('Classes & Timetable', 'Learning Areas', <Library className="w-5 h-5" />, '/school-admin/subjects'),
    nav('Classes & Timetable', 'Timetable Setup', <Settings className="w-5 h-5" />, '/school-admin/timetable/setup'),
    nav('Classes & Timetable', 'Generate Timetable', <Zap className="w-5 h-5" />, '/school-admin/timetable/generate'),
    nav('Classes & Timetable', 'View Timetable', <Calendar className="w-5 h-5" />, '/school-admin/timetable/view'),
    nav('Classes & Timetable', 'School Calendar Settings', <Calendar className="w-5 h-5" />, '/school-admin/settings'),

    nav('Finance', 'Fee Overview (Read-Only)', <CreditCard className="w-5 h-5" />, '/school-admin/fees'),
    nav('Finance', 'Finance Overview', <WalletCards className="w-5 h-5" />, '/school-admin/finance'),
    nav('Finance', 'Subscription & Receipts', <CreditCard className="w-5 h-5" />, '/school-admin/subscription-receipts'),

    nav('Staff & Payroll', 'Teachers', <UserCheck className="w-5 h-5" />, '/school-admin/teachers'),
    nav('Staff & Payroll', 'Teacher Assignments', <UserCheck className="w-5 h-5" />, '/school-admin/teacher-assignments'),
    nav('Staff & Payroll', 'Bursars', <WalletCards className="w-5 h-5" />, '/school-admin/bursars'),
    nav('Staff & Payroll', 'Librarians', <Library className="w-5 h-5" />, '/school-admin/librarians'),
    nav('Staff & Payroll', 'Store Keepers', <Package className="w-5 h-5" />, '/school-admin/store-keepers'),
    nav('Staff & Payroll', 'Staff Payroll', <DollarSign className="w-5 h-5" />, '/school-admin/payroll'),
    nav('Staff & Payroll', 'Staff Attendance', <ClipboardList className="w-5 h-5" />, '/school-admin/staff-attendance'),
    nav('Staff & Payroll', 'My Attendance', <Clock className="w-5 h-5" />, '/staff/attendance'),
    nav('Staff & Payroll', 'Assign Roles', <UserCheck className="w-5 h-5" />, '/school-admin/assign-roles'),

    nav('Communication', 'Communicate', <MessageSquare className="w-5 h-5" />, '/school-admin/communicate'),
    nav('Communication', 'Announcements', <Bell className="w-5 h-5" />, '/school-admin/announcements'),
    nav('Communication', 'SMS Wallet', <WalletCards className="w-5 h-5" />, '/school-admin/sms-wallet'),
    nav('Communication', 'SMS Settings', <Settings className="w-5 h-5" />, '/school-admin/sms-settings'),
    nav('Communication', 'Branding & Notifications', <Palette className="w-5 h-5" />, '/school-admin/branding'),

    nav('Library & Inventory', 'Library', <BookOpen className="w-5 h-5" />, '/school-admin/library'),
    nav('Library & Inventory', 'Inventory', <Package className="w-5 h-5" />, '/school-admin/inventory'),

    nav('Settings', 'Staff Attendance', <MapPin className="w-5 h-5" />, '/school-admin/settings/staff-attendance'),

    nav('Account', 'My Profile', <User className="w-5 h-5" />, '/school-admin/profile'),
    nav('Account', 'Refer & Earn', <Gift className="w-5 h-5" />, '/school-admin/refer-and-earn'),
    nav('Account', 'Change Password', <Settings className="w-5 h-5" />, '/school-admin/change-password'),
    nav('Account', 'Activity History', <Activity className="w-5 h-5" />, '/school-admin/activity'),
  ],
  'store-keeper': [
    { label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />, path: '/store-keeper' },
    { label: 'Staff Attendance', icon: <Clock className="w-5 h-5" />, path: '/staff/attendance' },
    { label: 'Inventory', icon: <Package className="w-5 h-5" />, path: '/store-keeper/inventory' },
    { label: 'My Profile', icon: <User className="w-5 h-5" />, path: '/staff/profile' },
  ],
  'bursar': [
    { label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />, path: '/bursar' },
    { label: 'Staff Attendance', icon: <Clock className="w-5 h-5" />, path: '/staff/attendance' },
    { label: 'Fee Management', icon: <CreditCard className="w-5 h-5" />, path: '/bursar/fees' },
    { label: 'Finance & Accounts', icon: <WalletCards className="w-5 h-5" />, path: '/bursar/finance' },
    { label: 'Refer & Earn', icon: <Gift className="w-5 h-5" />, path: '/bursar/refer-and-earn' },
    { label: 'My Profile', icon: <User className="w-5 h-5" />, path: '/staff/profile' },
  ],
  'librarian': [
    { label: 'Library', icon: <Library className="w-5 h-5" />, path: '/librarian/library' },
  ],
  'teacher': [
    { label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />, path: '/teacher' },
    { label: 'Staff Attendance', icon: <Clock className="w-5 h-5" />, path: '/staff/attendance' },
    { label: 'Class Teacher Workspace', icon: <Users className="w-5 h-5" />, path: '/teacher/class-dashboard' },
    { label: 'DoS Dashboard', icon: <GraduationCap className="w-5 h-5" />, path: '/dean-of-studies' },
    { label: 'DoS Results', icon: <FileText className="w-5 h-5" />, path: '/dean-of-studies/results' },
    { label: 'Combine Exams', icon: <FilePlus2 className="w-5 h-5" />, path: '/dean-of-studies/combine-exams' },
    { label: 'Stream Dashboard', icon: <BarChart3 className="w-5 h-5" />, path: '/dean-of-studies/stream-dashboard' },
    { label: 'Class Results', icon: <FileText className="w-5 h-5" />, path: '/teacher/results' },
    { label: 'Subject Teacher Workspace', icon: <BookOpen className="w-5 h-5" />, path: '/teacher/subject-dashboard' },
    { label: 'My Learning Areas', icon: <BookOpen className="w-5 h-5" />, path: '/teacher/my-subjects' },
    { label: 'Select My Learners', icon: <Users className="w-5 h-5" />, path: '/teacher/select-learners' },
    { label: 'My Personal Timetable', icon: <Calendar className="w-5 h-5" />, path: '/teacher/timetable' },
    { label: 'Results Upload', icon: <Upload className="w-5 h-5" />, path: '/teacher/results/assigned' },
    { label: 'View My Marks', icon: <Eye className="w-5 h-5" />, path: '/teacher/view-marks' },
    // Marklist removed per requirements — Class List kept
    { label: 'Class List', icon: <FileSpreadsheet className="w-5 h-5" />, path: '/teacher/class-list' },
    { label: 'Assessment Progress', icon: <BarChart3 className="w-5 h-5" />, path: '/teacher/assessment-progress' },
    { label: 'Student Attendance', icon: <ClipboardList className="w-5 h-5" />, path: '/teacher/attendance' },
    { label: 'Homework & Papers', icon: <BookOpen className="w-5 h-5" />, path: '/teacher/homework' },
    { label: 'Upload Papers', icon: <Upload className="w-5 h-5" />, path: '/teacher/upload-papers' },
    { label: 'My Learners', icon: <Users className="w-5 h-5" />, path: '/teacher/students' },
    { label: 'Lesson Plans', icon: <Sparkles className="w-5 h-5" />, path: '/teacher/lesson-plan' },
    { label: 'Curriculum Navigator', icon: <Brain className="w-5 h-5" />, path: '/teacher/curriculum' },
    { label: 'My Curriculum Tracker', icon: <Brain className="w-5 h-5" />, path: '/teacher/curriculum-tracker' },
    { label: 'Exam Generator', icon: <FileText className="w-5 h-5" />, path: '/teacher/exam-generator' },
    { label: 'Refer & Earn', icon: <Gift className="w-5 h-5" />, path: '/teacher/refer-and-earn' },
    { label: 'My Profile', icon: <User className="w-5 h-5" />, path: '/teacher/profile' },
    { label: 'Change Password', icon: <Settings className="w-5 h-5" />, path: '/teacher/change-password' },
  ],
  'student': [
    { label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />, path: '/student' },
    { label: 'My Results', icon: <Award className="w-5 h-5" />, path: '/student/results' },
    { label: 'Fees', icon: <CreditCard className="w-5 h-5" />, path: '/student/fees' },
    { label: 'Student Attendance', icon: <ClipboardList className="w-5 h-5" />, path: '/student/attendance' },
    { label: 'Homework', icon: <BookOpen className="w-5 h-5" />, path: '/student/homework' },
    { label: 'Papers', icon: <FileText className="w-5 h-5" />, path: '/student/papers' },
    { label: 'Report Card', icon: <FileText className="w-5 h-5" />, path: '/student/report-card' },
    { label: 'My Portfolio', icon: <Award className="w-5 h-5" />, path: '/student/portfolio' },
    { label: 'Change Password', icon: <Settings className="w-5 h-5" />, path: '/student/change-password' },
  ],
  'parent': [
    { label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />, path: '/parent' },
    { label: 'My Children', icon: <Users className="w-5 h-5" />, path: '/parent/children' },
    { label: 'Fees', icon: <CreditCard className="w-5 h-5" />, path: '/parent/fees' },
    { label: 'Fee Transcript', icon: <FileText className="w-5 h-5" />, path: '/parent/fee-transcript' },
    { label: 'Conferences', icon: <MessageSquare className="w-5 h-5" />, path: '/parent/conferences' },
    { label: 'AI Assistant', icon: <Bot className="w-5 h-5" />, path: '/parent/chatbot' },
    { label: 'Report Card', icon: <FileText className="w-5 h-5" />, path: '/parent/report-card' },
    { label: 'My Profile', icon: <User className="w-5 h-5" />, path: '/parent/profile' },
    { label: 'Change Password', icon: <Settings className="w-5 h-5" />, path: '/parent/change-password' },
  ],
};

const ROLE_DASHBOARDS: Record<string, string> = {
  'school_admin': '/school-admin',
  'bursar': '/bursar',
  'librarian': '/librarian/library',
  'teacher': '/teacher',
  'student': '/student',
  'parent': '/parent',
  'super_admin': '/super-admin',
  'reseller_super_admin': '/reseller-admin',
  'master_super_admin': '/master-admin',
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [zoomAvatar, setZoomAvatar] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const { user, signOut, schoolData } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [additionalRoles, setAdditionalRoles] = useState<string[]>([]);
  const [isClassTeacher, setIsClassTeacher] = useState(false);
  const [hasSubjectAssignments, setHasSubjectAssignments] = useState(false);
  const [isDoS, setIsDoS] = useState(false);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [user?.avatarUrl]);

  useEffect(() => {
    if (!user?.id) return;
    const checkRoles = async () => {
      try {
        const { data: profileData } = await (supabase as any)
          .from('profiles')
          .select('secondary_roles')
          .eq('id', user.id)
          .maybeSingle();
        if (profileData?.secondary_roles && Array.isArray(profileData.secondary_roles)) {
          setAdditionalRoles(profileData.secondary_roles);
        }
      } catch (err) { /* secondary_roles column may not exist yet */ }

      if (user.role === 'teacher') {
        const { data: teacherData } = await (supabase as any)
          .from('teachers')
          .select('is_class_teacher, is_dean_of_studies, id, school_id')
          .eq('profile_id', user.id)
          .maybeSingle();
        setIsClassTeacher(Boolean(teacherData?.is_class_teacher));
        if (teacherData?.id) {
          const { count: assignmentCount } = await (supabase as any)
            .from('teacher_subject_assignments')
            .select('id', { count: 'exact', head: true })
            .eq('teacher_id', teacherData.id)
            .eq('is_active', true);
          setHasSubjectAssignments((assignmentCount || 0) > 0);
        }
        if (teacherData?.school_id) {
          const { data: schoolInfo } = await (supabase as any)
            .from('schools')
            .select('dean_of_studies_id')
            .eq('id', teacherData.school_id)
            .maybeSingle();
          if (teacherData.is_dean_of_studies || schoolInfo?.dean_of_studies_id === teacherData.id) setIsDoS(true);
        }
      }
    };
    checkRoles();
  }, [user?.id, user?.role]);

  const [examRedirectOpen, setExamRedirectOpen] = useState(false);
  const roleKey = user?.role?.replace(/_/g, '-') || '';
  let navItems = [...(navConfig[roleKey] || [])];

  // Add Assessments nav link for DoS users
  if (user?.role === 'teacher' && isDoS) {
    // Insert the Assessments link after Assessment Progress
    const assessmentProgressIndex = navItems.findIndex(item => item.path === '/teacher/assessment-progress');
    const assessmentsLink: NavItem = { 
      label: 'Manage Assessments', 
      icon: <BookOpen className="w-5 h-5" />, 
      path: '/teacher/assessments' 
    };
    if (assessmentProgressIndex >= 0) {
      navItems.splice(assessmentProgressIndex + 1, 0, assessmentsLink);
    } else {
      navItems.push(assessmentsLink);
    }
  }

  if (user?.role === 'teacher') {
    navItems = navItems.filter(item => {
      if (item.path === '/teacher/class-dashboard' && !isClassTeacher) return false;
      if (item.path === '/teacher/subject-dashboard' && !hasSubjectAssignments) return false;
      if ((item.path === '/dean-of-studies' || item.path === '/dean-of-studies/results' || item.path === '/dean-of-studies/stream-dashboard') && !isDoS) return false;
      if (item.path === '/teacher/results' && !isClassTeacher) return false;
      return true;
    });
  }

  const canSwitchToAdmin = user?.role === 'teacher' && additionalRoles.includes('school_admin');
  const canSwitchToTeacher = user?.role === 'school_admin' && additionalRoles.includes('teacher');

  const handleLogout = async () => {
    try {
      await signOut();
      navigate('/auth/login');
    } catch (error) {
      // AuthContext shows the actionable cleanup/sign-out error; keep this account open.
      console.warn('Sign-out was not completed:', error);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F3EF]">
      <ImpersonationBanner />
      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside className={`fixed top-0 left-0 z-50 h-full w-64 bg-[#1A1A1A] text-white transition-transform duration-300 lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between p-4 border-b border-gray-800">
          <Link to="/" className="flex items-center gap-2">
            {schoolData?.logo_url ? (
              <img src={schoolData.logo_url} alt={schoolData.name} className="w-8 h-8 rounded-lg object-contain bg-white p-0.5" />
            ) : (
              <img src="/logo.png" alt="Zamifu Analytics" className="w-8 h-8 rounded-lg object-contain" />
            )}
            <span className="text-lg font-bold truncate max-w-[140px]">{schoolData?.name || 'Zamifu Analytics'}</span>
          </Link>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 flex flex-col h-[calc(100%-65px)]">
          <div className="flex items-center gap-3 mb-6 px-2 py-3 bg-gray-800/50 rounded-xl">
            <div
              className="w-16 h-16 rounded-full bg-[#2563EB] flex items-center justify-center text-sm font-bold overflow-hidden flex-shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
              onClick={() => user?.avatarUrl && setZoomAvatar(true)}
              title={user?.avatarUrl ? 'Click to zoom' : undefined}
            >
              {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" /> : <>{user?.firstName?.[0]}{user?.lastName?.[0]}</>}
            </div>
            <div>
              <p className="text-sm font-medium">{user?.firstName} {user?.lastName}</p>
              <p className="text-xs text-gray-400 capitalize">{user?.role?.replace(/_/g, ' ')}</p>
              {isClassTeacher && (
                <p className="text-xs text-emerald-400 mt-0.5 font-medium">Class Teacher</p>
              )}
              {hasSubjectAssignments && (
                <p className="text-xs text-sky-400 mt-0.5 font-medium">Subject Teacher</p>
              )}
              {isDoS && (
                <p className="text-xs text-purple-400 mt-0.5 font-medium">Dean of Studies</p>
              )}
              {additionalRoles.length > 0 && (
                <p className="text-xs text-blue-400 mt-0.5">+{additionalRoles.map(r => r.replace(/_/g, ' ')).join(', ')}</p>
              )}
            </div>
          </div>

          <nav className="space-y-1 flex-1 overflow-y-auto">
            {navItems.map((item, index) => {
              const opensLearnGenerator = item.path === '/school-admin/exam-generator' || item.path === '/teacher/exam-generator';
              const previousGroup = index > 0 ? navItems[index - 1].group : undefined;
              const showGroupHeader = Boolean(item.group) && item.group !== previousGroup;
              return (
                <Fragment key={item.path}>
                {showGroupHeader && (
                  <p className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
                    {item.group}
                  </p>
                )}
                <Link
                  to={item.path}
                  onClick={(event) => {
                    setSidebarOpen(false);
                    if (opensLearnGenerator) {
                      event.preventDefault();
                      setExamRedirectOpen(true);
                    }
                  }}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all ${
                    location.pathname === item.path
                      ? 'bg-[#2563EB] text-white'
                      : 'text-gray-300 hover:bg-gray-800 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span className="flex-1">{item.label}</span>
                  {opensLearnGenerator && <ExternalLink className="h-3.5 w-3.5 opacity-60" />}
                </Link>
                </Fragment>
              );
            })}
          </nav>

          <ExamGeneratorRedirectModal open={examRedirectOpen} onClose={() => setExamRedirectOpen(false)} />

          <div className="mt-4 pt-4 border-t border-gray-800 space-y-2">
            {canSwitchToAdmin && (
              <Link
                to="/school-admin"
                onClick={() => setSidebarOpen(false)}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-yellow-400 hover:bg-yellow-600 hover:text-white transition-all w-full font-medium"
              >
                <RefreshCw className="w-5 h-5" />
                Switch to Admin View
              </Link>
            )}
            {canSwitchToTeacher && (
              <Link
                to="/teacher"
                onClick={() => setSidebarOpen(false)}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-yellow-400 hover:bg-yellow-600 hover:text-white transition-all w-full font-medium"
              >
                <RefreshCw className="w-5 h-5" />
                Switch to Teacher View
              </Link>
            )}
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-green-400 hover:bg-green-600 hover:text-white transition-all w-full font-medium"
            >
              <MessageSquare className="w-5 h-5 flex-shrink-0" />
              Chat with Support on WhatsApp
            </a>
            <button
              onClick={handleLogout}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm bg-red-600/20 text-red-400 hover:bg-red-600 hover:text-white transition-all w-full font-medium"
            >
              <LogOut className="w-5 h-5" />
              Logout
            </button>
          </div>
        </div>
      </aside>

      <div className="lg:ml-64 min-h-screen min-w-0 overflow-x-hidden">
        <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-md border-b border-[#E5E5E5] px-3 sm:px-4 md:px-6 py-2 sm:py-3">
          <div className="flex items-center justify-between">
            <button 
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 hover:bg-gray-100 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden lg:flex items-center gap-2">
              {schoolData?.logo_url ? (
                <img src={schoolData.logo_url} alt={schoolData.name} className="w-7 h-7 rounded-lg object-contain bg-gray-100 p-0.5" />
              ) : (
                <img src="/logo.png" alt="Zamifu Analytics" className="w-7 h-7 rounded-lg object-contain" />
              )}
              <span className="text-base font-bold text-[#111111]">{schoolData?.name || 'Zamifu Analytics'}</span>
            </div>
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <PWAInstallButton variant="icon" />
              {['school_admin','teacher','bursar','store_keeper','librarian','student','parent'].includes(user?.role || '') && <NotificationBell key={user?.id} />}
              <Link to="/" className="text-sm text-[#666666] hover:text-[#111111] flex items-center gap-1">
                <Home className="w-4 h-4" />
                <span className="hidden sm:inline">Home</span>
              </Link>
              <a
                href={SUPPORT_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden md:flex items-center gap-1.5 text-sm text-green-600 hover:text-green-800 font-medium"
                title="Chat with Support on WhatsApp"
              >
                <MessageSquare className="w-4 h-4 flex-shrink-0" />
                <span>Chat with Support on WhatsApp</span>
              </a>
              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 text-sm text-red-600 hover:text-red-800 font-medium"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Logout</span>
              </button>
              {zoomAvatar && user?.avatarUrl && (
                <PhotoZoomModal
                  photoUrl={user.avatarUrl}
                  altText={`${user.firstName} ${user.lastName}`}
                  onClose={() => setZoomAvatar(false)}
                />
              )}
              {user?.avatarUrl && !avatarLoadError ? (
                <img
                  src={user.avatarUrl}
                  alt={user.firstName}
                  onError={() => setAvatarLoadError(true)}
                  className="w-10 h-10 sm:w-12 sm:h-12 lg:w-16 lg:h-16 rounded-full object-cover border-2 border-gray-200 cursor-zoom-in hover:border-blue-400 hover:shadow-md transition-all flex-shrink-0"
                  onClick={() => setZoomAvatar(true)}
                  title="Click to zoom"
                />
              ) : (
                <div className="w-10 h-10 sm:w-12 sm:h-12 lg:w-16 lg:h-16 rounded-full bg-[#2563EB] flex-shrink-0 flex items-center justify-center text-white text-sm font-bold">
                  {user?.firstName?.[0]}{user?.lastName?.[0]}
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="min-w-0 overflow-x-hidden p-3 sm:p-4 md:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
