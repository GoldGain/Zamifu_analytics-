import { Routes, Route, Navigate } from 'react-router';
import { Toaster } from '@/components/ui/sonner';
import { Suspense, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { TrialProvider } from '@/contexts/TrialContext';
import MainLayout from '@/components/layout/MainLayout';
import DashboardLayout from '@/components/layout/DashboardLayout';
import ErrorBoundary from '@/components/ErrorBoundary';
import PWAInstallBanner from '@/components/PWAInstallBanner';
import PWAFloatingButton from '@/components/PWAFloatingButton';
import AIAssistant from '@/components/AIAssistant';
import Home from '@/pages/Home';
import Login from '@/pages/auth/Login';
import Register from '@/pages/auth/Register';
import SchoolRegister from '@/pages/auth/SchoolRegister';
import ForgotPassword from '@/pages/auth/ForgotPassword';
import ResetPassword from '@/pages/auth/ResetPassword';

// Master Admin pages
import MasterAdminDashboard from '@/pages/dashboard/master-admin/Dashboard';
import MasterAdminResellers from '@/pages/dashboard/master-admin/Resellers';
import MasterAdminSchools from '@/pages/dashboard/master-admin/Schools';
import MasterAdminStudents from '@/pages/dashboard/master-admin/Students';
import MasterAdminPayments from '@/pages/dashboard/master-admin/Payments';
import MasterAdminSettings from '@/pages/dashboard/master-admin/Settings';
import MasterAdminImpersonation from '@/pages/dashboard/master-admin/Impersonation';
// Reseller Admin pages
import ResellerDashboard from '@/pages/dashboard/reseller-admin/Dashboard';
import ResellerSchools from '@/pages/dashboard/reseller-admin/Schools';
import ResellerSchoolAdmins from '@/pages/dashboard/reseller-admin/SchoolAdmins';
import ResellerPayments from '@/pages/dashboard/reseller-admin/Payments';
import ResellerChangePassword from '@/pages/dashboard/reseller-admin/ChangePassword';
import ResellerAccessControl from '@/pages/dashboard/reseller-admin/AccessControl';
import ResellerPricing from '@/pages/dashboard/reseller-admin/Pricing';
import ResellerStudents from '@/pages/dashboard/reseller-admin/Students';
import ResellerCommunicate from '@/pages/dashboard/reseller-admin/Communicate';
import ResellerSmsUsage from '@/pages/dashboard/reseller-admin/SmsUsage';
import ResellerSubscriptions from '@/pages/dashboard/reseller-admin/Subscriptions';
import SchoolAdminStoreKeepers from '@/pages/dashboard/school-admin/StoreKeepers';
import ReferAndEarn from '@/pages/dashboard/referrals/ReferAndEarn';
import ResellerReferralPayouts from '@/pages/dashboard/reseller-admin/ReferralPayouts';
import SchoolPortalLockGate from '@/components/SchoolPortalLockGate';
import { supabaseUntyped } from '@/lib/supabase/client';
// Dashboard pages
import SuperAdminDashboard from '@/pages/dashboard/super-admin/Dashboard';
import SuperAdminSchools from '@/pages/dashboard/super-admin/Schools';
import SuperAdminAnalytics from '@/pages/dashboard/super-admin/Analytics';
import SuperAdminSettings from '@/pages/dashboard/super-admin/Settings';
import SchoolAdminDashboard from '@/pages/dashboard/school-admin/Dashboard';
import SchoolAdminStudents from '@/pages/dashboard/school-admin/Students';
import SchoolAdminLeavingCertificate from '@/pages/dashboard/school-admin/LeavingCertificate';
import SchoolAdminBulkStudentImport from '@/pages/dashboard/school-admin/BulkStudentImport';
import SchoolAdminGraduatedStudents from '@/pages/dashboard/school-admin/GraduatedStudents';
import SchoolAdminTeachers from '@/pages/dashboard/school-admin/Teachers';
import SchoolAdminBursars from '@/pages/dashboard/school-admin/Bursars';
import SchoolAdminLibrarians from '@/pages/dashboard/school-admin/Librarians';
import SchoolAdminClasses from '@/pages/dashboard/school-admin/Classes';
import SchoolAdminFees from '@/pages/dashboard/school-admin/Fees';
import BursarDashboard from '@/pages/dashboard/bursar/Dashboard';
import BursarFees from '@/pages/dashboard/bursar/Fees';
import SchoolAdminResults from '@/pages/dashboard/school-admin/Results';
import DoSResults from '@/pages/dashboard/dean-of-studies/Results';
import ClassTeacherResults from '@/pages/dashboard/class-teacher/Results';
import SchoolAdminAnnouncements from '@/pages/dashboard/school-admin/Announcements';
import SchoolAdminSubjects from '@/pages/dashboard/school-admin/Subjects';
import SchoolAdminSubjectGroups from '@/pages/dashboard/school-admin/SubjectGroups';
import LearnerOptionalSubjects from '@/pages/dashboard/school-admin/LearnerOptionalSubjects';
import SchoolAdminBranding from '@/pages/dashboard/school-admin/Branding';
import SchoolAdminTimetableSetup from '@/pages/dashboard/school-admin/TimetableSetup';
import SchoolAdminTimetableGenerate from '@/pages/dashboard/school-admin/TimetableGenerate';
import SchoolAdminAssignTeachers from '@/pages/dashboard/school-admin/AssignTeachers';
import SchoolAdminAssessments from '@/pages/dashboard/school-admin/Assessments';
import SchoolAdminAssignRoles from '@/pages/dashboard/school-admin/AssignRoles';
import SchoolAdminAssessmentProgress from '@/pages/dashboard/school-admin/AssessmentProgress';
import SchoolAdminCurriculumTracker from '@/pages/dashboard/school-admin/CurriculumTracker';
import SchoolAdminCommunicate from '@/pages/dashboard/school-admin/Communicate';
import SchoolAdminPromoteClass from '@/pages/dashboard/school-admin/PromoteClass';
import SchoolAdminClassList from '@/pages/dashboard/school-admin/ClassList';
import SchoolAdminSMSSettings from '@/pages/dashboard/school-admin/SMSSettings';
import SchoolAdminSMSWallet from '@/pages/dashboard/school-admin/SMSWallet';
import SchoolAdminSchoolSettings from '@/pages/dashboard/school-admin/SchoolSettings';
import SchoolAdminStaffAttendanceSettings from '@/pages/dashboard/school-admin/StaffAttendanceSettings';
import SchoolAdminStaffAttendanceReport from '@/pages/dashboard/school-admin/StaffAttendanceReport';
import MyStaffAttendance from '@/pages/dashboard/staff/MyAttendance';
import StaffProfile from '@/pages/dashboard/staff/Profile';
import SchoolAdminSubscriptionReceipts from '@/pages/dashboard/school-admin/SubscriptionReceipts';
import SchoolAdminActivityHistory from '@/pages/dashboard/school-admin/ActivityHistory';
import SchoolAdminLibrary from '@/pages/dashboard/school-admin/Library';
import SchoolAdminInventory from '@/pages/dashboard/school-admin/Inventory';
import StoreKeeperDashboard from '@/pages/dashboard/store-keeper/Dashboard';
import SchoolAdminPayroll from '@/pages/dashboard/school-admin/Payroll';
import FinancePage from '@/pages/dashboard/finance/FinancePage';
import DeanOfStudiesDashboard from '@/pages/dashboard/dean-of-studies/Dashboard';
import TeacherDashboard from '@/pages/dashboard/teacher/Dashboard';
import TeacherResultsUpload from '@/pages/dashboard/teacher/ResultsUpload';
import AssignedSubjectsUpload from '@/pages/dashboard/teacher/AssignedSubjectsUpload';
import TeacherAttendance from '@/pages/dashboard/teacher/Attendance';
import TeacherHomework from '@/pages/dashboard/teacher/Homework';
import TeacherUploadPapers from '@/pages/dashboard/teacher/UploadPapers';
import TeacherAnalytics from '@/pages/dashboard/teacher/Analytics';
import TeacherStudents from '@/pages/dashboard/teacher/Students';
import TeacherLessonPlan from '@/pages/dashboard/teacher/LessonPlan';
import TeacherMySubjects from '@/pages/dashboard/teacher/MySubjects';
import TeacherSelectMyLearners from '@/pages/dashboard/teacher/SelectMyLearners';
import TeacherExamTimetable from '@/pages/dashboard/teacher/ExamTimetable';
import TeacherViewMarks from '@/pages/dashboard/teacher/ViewMarks';
import TeacherAssessmentProgress from '@/pages/dashboard/teacher/AssessmentProgress';
import TeacherTimetable from '@/pages/dashboard/teacher/Timetable';
import ClassTeacherDashboard from '@/pages/dashboard/class-teacher/Dashboard';
import SubjectTeacherDashboard from '@/pages/dashboard/subject-teacher/Dashboard';
import StreamDashboard from '@/pages/dashboard/stream/Dashboard';
import StudentDashboard from '@/pages/dashboard/student/Dashboard';
import StudentResults from '@/pages/dashboard/student/Results';
import StudentPapers from '@/pages/dashboard/student/Papers';
import StudentFees from '@/pages/dashboard/student/Fees';
import StudentAttendance from '@/pages/dashboard/student/Attendance';
import StudentHomework from '@/pages/dashboard/student/Homework';
import ParentDashboard from '@/pages/dashboard/parent/Dashboard';
import ParentChildren from '@/pages/dashboard/parent/Children';
import ParentFees from '@/pages/dashboard/parent/Fees';
import ParentConferences from '@/pages/dashboard/parent/Conferences';
import ParentChatbot from '@/pages/dashboard/parent/Chatbot';
import ParentChildReportCard from '@/pages/dashboard/parent/ChildReportCard';
import StudentReportCard from '@/pages/dashboard/student/ReportCard';
import StudentChangePassword from '@/pages/dashboard/student/ChangePassword';
import StudentPortfolio from '@/pages/dashboard/student/Portfolio';
import SchoolAdminChangePassword from '@/pages/dashboard/school-admin/ChangePassword';
import SchoolAdminAttendance from '@/pages/dashboard/school-admin/Attendance';
import TeacherChangePassword from '@/pages/dashboard/teacher/ChangePassword';
import ParentChangePassword from '@/pages/dashboard/parent/ChangePassword';
import TimetableView from '@/pages/dashboard/TimetableView';
import TeacherCurriculumNavigator from '@/pages/dashboard/teacher/CurriculumNavigator';
import TeacherCurriculumTracker from '@/pages/dashboard/teacher/CurriculumTracker';
import ExamGeneratorPage from '@/pages/dashboard/teacher/ExamGeneratorPage';
import TeacherProfile from '@/pages/dashboard/teacher/Profile';
import TeacherMarklist from '@/pages/dashboard/teacher/Marklist';
import TeacherClassList from '@/pages/dashboard/teacher/ClassList';
import PathwayFinder from '@/components/PathwayFinder';
import SchoolAdminProfile from '@/pages/dashboard/school-admin/Profile';
import SchoolAdminRecycleBin from '@/pages/dashboard/school-admin/RecycleBin';
import CombineExams from '@/pages/dashboard/CombineExams';
import ParentProfile from '@/pages/dashboard/parent/Profile';
import ParentFeeTranscript from '@/pages/dashboard/parent/FeeTranscript';
// Legal pages
import PrivacyPolicy from '@/pages/legal/PrivacyPolicy';
import TermsOfService from '@/pages/legal/TermsOfService';
import CookiePolicy from '@/pages/legal/CookiePolicy';
import DataProcessingAgreement from '@/pages/legal/DataProcessingAgreement';
import Confidentiality from '@/pages/legal/Confidentiality';
import AccountDeletion from '@/pages/legal/AccountDeletion';

function LoadingSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F5F3EF]">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#2563EB]" />
    </div>
  );
}

function ProtectedRoute({
  children,
  allowedRoles,
  lockTarget,
}: {
  children: React.ReactNode;
  allowedRoles: string[];
  lockTarget?: 'school_admin' | 'dean_of_studies';
}) {
  const { user, loading } = useAuth();
  const [dosAuthorization, setDosAuthorization] = useState<'checking' | 'authorized' | 'denied'>(() => (
    lockTarget === 'dean_of_studies' && user?.role === 'teacher' ? 'checking' : 'authorized'
  ));
  const [dosCheckedUserId, setDosCheckedUserId] = useState<string | null>(null);

  useEffect(() => {
    if (lockTarget !== 'dean_of_studies' || user?.role !== 'teacher' || !user?.id) return;
    let cancelled = false;
    (async () => {
      const { data: teacher } = await supabaseUntyped.from('teachers').select('id, school_id, is_dean_of_studies').eq('profile_id', user.id).maybeSingle();
      let authorized = Boolean(teacher?.is_dean_of_studies);
      if (!authorized && teacher?.school_id) {
        const { data: school } = await supabaseUntyped.from('schools').select('dean_of_studies_id').eq('id', teacher.school_id).maybeSingle();
        authorized = school?.dean_of_studies_id === teacher.id;
      }
      if (!cancelled) {
        setDosAuthorization(authorized ? 'authorized' : 'denied');
        setDosCheckedUserId(user.id);
      }
    })().catch(() => {
      if (!cancelled) {
        setDosAuthorization('denied');
        setDosCheckedUserId(user.id);
      }
    });
    return () => { cancelled = true; };
  }, [lockTarget, user?.id, user?.role]);

  if (loading) {
    return <LoadingSpinner />;
  }

  if (!user) return <Navigate to="/auth/login" replace />;
  if (!allowedRoles.includes(user.role)) return <Navigate to="/" replace />;

  if (lockTarget === 'dean_of_studies' && user.role === 'teacher' && (dosAuthorization === 'checking' || dosCheckedUserId !== user.id)) return <LoadingSpinner />;
  if (lockTarget === 'dean_of_studies' && dosAuthorization === 'denied') return <Navigate to="/teacher" replace />;

  const schoolScopedRole = ['school_admin', 'bursar', 'librarian', 'store_keeper', 'teacher', 'student', 'parent'].includes(user.role);
  const body = schoolScopedRole ? (
    <SchoolPortalLockGate target={lockTarget} enforceBilling>
      {children}
    </SchoolPortalLockGate>
  ) : (
    children
  );

  return (
    <ErrorBoundary>
      <Suspense fallback={<LoadingSpinner />}>
        <DashboardLayout>{body}</DashboardLayout>
      </Suspense>
    </ErrorBoundary>
  );
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<LoadingSpinner />}>
        <MainLayout>{children}</MainLayout>
      </Suspense>
    </ErrorBoundary>
  );
}

function AppRoutes() {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <Routes>
      {/* Public routes */}
      <Route path="/" element={<PublicRoute><Home /></PublicRoute>} />
      <Route path="/auth/login" element={<Login />} />
      <Route path="/auth/register" element={<SchoolRegister />} />
      <Route path="/auth/register/account" element={<Register />} />
      <Route path="/register-school" element={<SchoolRegister />} />
      <Route path="/auth/forgot-password" element={<ForgotPassword />} />
      <Route path="/auth/reset-password" element={<ResetPassword />} />

      {/* Master Super Admin routes */}
      <Route path="/master-admin" element={<ProtectedRoute allowedRoles={['master_super_admin']}><MasterAdminDashboard /></ProtectedRoute>} />
      <Route path="/master-admin/resellers" element={<ProtectedRoute allowedRoles={['master_super_admin']}><MasterAdminResellers /></ProtectedRoute>} />
      <Route path="/master-admin/schools" element={<ProtectedRoute allowedRoles={['master_super_admin']}><MasterAdminSchools /></ProtectedRoute>} />
      <Route path="/master-admin/students" element={<ProtectedRoute allowedRoles={['master_super_admin']}><MasterAdminStudents /></ProtectedRoute>} />
      <Route path="/master-admin/payments" element={<ProtectedRoute allowedRoles={['master_super_admin']}><MasterAdminPayments /></ProtectedRoute>} />
      <Route path="/master-admin/settings" element={<ProtectedRoute allowedRoles={['master_super_admin']}><MasterAdminSettings /></ProtectedRoute>} />
      <Route path="/master-admin/impersonation" element={<ProtectedRoute allowedRoles={['master_super_admin']}><MasterAdminImpersonation /></ProtectedRoute>} />
      {/* Reseller Super Admin routes */}
      <Route path="/reseller-admin" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerDashboard /></ProtectedRoute>} />
      <Route path="/reseller-admin/schools" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerSchools /></ProtectedRoute>} />
      <Route path="/reseller-admin/school-admins" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerSchoolAdmins /></ProtectedRoute>} />
      <Route path="/reseller-admin/payments" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerPayments /></ProtectedRoute>} />
      <Route path="/reseller-admin/pricing" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerPricing /></ProtectedRoute>} />
      <Route path="/reseller-admin/access-control" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerAccessControl /></ProtectedRoute>} />
      <Route path="/reseller-admin/students" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerStudents /></ProtectedRoute>} />
      <Route path="/reseller-admin/communicate" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerCommunicate /></ProtectedRoute>} />
      <Route path="/reseller-admin/sms-usage" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerSmsUsage /></ProtectedRoute>} />
      <Route path="/reseller-admin/subscriptions" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerSubscriptions /></ProtectedRoute>} />
      <Route path="/reseller-admin/change-password" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerChangePassword /></ProtectedRoute>} />
          <Route path="/reseller-admin/referral-payouts" element={<ProtectedRoute allowedRoles={['reseller_super_admin']}><ResellerReferralPayouts /></ProtectedRoute>} />
      {/* Super Admin routes */}
      <Route path="/super-admin" element={<ProtectedRoute allowedRoles={['super_admin']}><SuperAdminDashboard /></ProtectedRoute>} />
      <Route path="/super-admin/schools" element={<ProtectedRoute allowedRoles={['super_admin']}><SuperAdminSchools /></ProtectedRoute>} />
      <Route path="/super-admin/analytics" element={<ProtectedRoute allowedRoles={['super_admin']}><SuperAdminAnalytics /></ProtectedRoute>} />
      <Route path="/super-admin/settings" element={<ProtectedRoute allowedRoles={['super_admin']}><SuperAdminSettings /></ProtectedRoute>} />

      {/* School Admin routes */}
      <Route path="/school-admin" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminDashboard /></ProtectedRoute>} />
      <Route path="/school-admin/dashboard" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminDashboard /></ProtectedRoute>} />
      <Route path="/school-admin/promote-next-term" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminPromoteClass /></ProtectedRoute>} />
      <Route path="/school-admin/stream-dashboard" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><Navigate to="/school-admin/dashboard" replace /></ProtectedRoute>} />
      <Route path="/school-admin/students" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminStudents /></ProtectedRoute>} />
      <Route path="/school-admin/leaving-certificate" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminLeavingCertificate /></ProtectedRoute>} />
          <Route path="/school-admin/store-keepers" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminStoreKeepers /></ProtectedRoute>} />
          <Route path="/school-admin/refer-and-earn" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><ReferAndEarn /></ProtectedRoute>} />
      <Route path="/school-admin/recycle-bin" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminRecycleBin /></ProtectedRoute>} />
      <Route path="/school-admin/students/bulk-import" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminBulkStudentImport /></ProtectedRoute>} />
      <Route path="/school-admin/graduated-students" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminGraduatedStudents /></ProtectedRoute>} />
      <Route path="/school-admin/teachers" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminTeachers /></ProtectedRoute>} />
      <Route path="/school-admin/bursars" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminBursars /></ProtectedRoute>} />
      <Route path="/school-admin/librarians" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminLibrarians /></ProtectedRoute>} />
      <Route path="/school-admin/fees" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminFees readOnly /></ProtectedRoute>} />
      <Route path="/school-admin/payroll" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminPayroll /></ProtectedRoute>} />
      <Route path="/school-admin/finance" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><FinancePage mode="admin" /></ProtectedRoute>} />
      <Route path="/school-admin/classes" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminClasses /></ProtectedRoute>} />
      <Route path="/school-admin/results" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminResults /></ProtectedRoute>} />
      <Route path="/school-admin/exam-generator" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><ExamGeneratorPage /></ProtectedRoute>} />
      <Route path="/school-admin/upload-results" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><TeacherResultsUpload privileged /></ProtectedRoute>} />
      <Route path="/school-admin/combine-exams" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><CombineExams /></ProtectedRoute>} />
      <Route path="/school-admin/announcements" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminAnnouncements /></ProtectedRoute>} />
      <Route path="/school-admin/subjects" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminSubjects /></ProtectedRoute>} />
      <Route path="/school-admin/library" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminLibrary /></ProtectedRoute>} />
      <Route path="/school-admin/inventory" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminInventory /></ProtectedRoute>} />
      <Route path="/school-admin/subject-groups" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminSubjectGroups /></ProtectedRoute>} />
      <Route path="/school-admin/optional-subjects" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><LearnerOptionalSubjects /></ProtectedRoute>} />
      <Route path="/school-admin/branding" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminBranding /></ProtectedRoute>} />
	      <Route path="/school-admin/attendance" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminAttendance /></ProtectedRoute>} />
      <Route path="/school-admin/timetable/setup" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminTimetableSetup /></ProtectedRoute>} />
      <Route path="/school-admin/timetable/generate" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminTimetableGenerate /></ProtectedRoute>} />
      <Route path="/school-admin/timetable/assign" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminAssignTeachers /></ProtectedRoute>} />
      <Route path="/school-admin/teacher-assignments" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminAssignTeachers /></ProtectedRoute>} />
      <Route path="/school-admin/change-password" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminChangePassword /></ProtectedRoute>} />
      <Route path="/school-admin/profile" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminProfile /></ProtectedRoute>} />
      <Route path="/school-admin/assessments" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminAssessments /></ProtectedRoute>} />
      <Route path="/school-admin/assign-roles" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminAssignRoles /></ProtectedRoute>} />
      <Route path="/school-admin/assessment-progress" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminAssessmentProgress /></ProtectedRoute>} />
      <Route path="/school-admin/curriculum-tracker" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminCurriculumTracker /></ProtectedRoute>} />
      <Route path="/school-admin/communicate" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminCommunicate /></ProtectedRoute>} />
      <Route path="/school-admin/sms-settings" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminSMSSettings /></ProtectedRoute>} />
      <Route path="/school-admin/sms-wallet" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminSMSWallet /></ProtectedRoute>} />
      <Route path="/school-admin/subscription-receipts" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminSubscriptionReceipts /></ProtectedRoute>} />
      <Route path="/school-admin/activity" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminActivityHistory /></ProtectedRoute>} />
      <Route path="/school-admin/settings" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminSchoolSettings /></ProtectedRoute>} />
      <Route path="/school-admin/settings/staff-attendance" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminStaffAttendanceSettings /></ProtectedRoute>} />
      <Route path="/school-admin/staff-attendance" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminStaffAttendanceReport /></ProtectedRoute>} />
      <Route path="/school-admin/promote-class" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminPromoteClass /></ProtectedRoute>} />
      <Route path="/school-admin/class-list" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><SchoolAdminClassList /></ProtectedRoute>} />
      <Route path="/school-admin/timetable/view" element={<ProtectedRoute allowedRoles={['school_admin']} lockTarget="school_admin"><TimetableView /></ProtectedRoute>} />

      {/* Bursar routes */}
      <Route path="/bursar" element={<ProtectedRoute allowedRoles={['bursar']}><BursarDashboard /></ProtectedRoute>} />
      <Route path="/bursar/fees" element={<ProtectedRoute allowedRoles={['bursar']}><BursarFees /></ProtectedRoute>} />
      <Route path="/bursar/finance" element={<ProtectedRoute allowedRoles={['bursar']}><FinancePage mode="bursar" /></ProtectedRoute>} />
      
      {/* Store Keeper routes */}
      <Route path="/store-keeper" element={<ProtectedRoute allowedRoles={['store_keeper']}><StoreKeeperDashboard /></ProtectedRoute>} />
      <Route path="/store-keeper/inventory" element={<ProtectedRoute allowedRoles={['store_keeper']}><SchoolAdminInventory /></ProtectedRoute>} />
          <Route path="/bursar/refer-and-earn" element={<ProtectedRoute allowedRoles={['bursar']}><ReferAndEarn /></ProtectedRoute>} />

      {/* Librarian routes: the existing Library workspace, no school-admin modules */}
      <Route path="/librarian" element={<ProtectedRoute allowedRoles={['librarian']} lockTarget="school_admin"><Navigate to="/librarian/library" replace /></ProtectedRoute>} />
      <Route path="/librarian/library" element={<ProtectedRoute allowedRoles={['librarian']} lockTarget="school_admin"><SchoolAdminLibrary /></ProtectedRoute>} />

      {/* Staff self-service attendance for every tracked staff role */}
      <Route path="/staff/attendance" element={<ProtectedRoute allowedRoles={['teacher', 'bursar', 'store_keeper', 'school_admin']}><MyStaffAttendance /></ProtectedRoute>} />
      <Route path="/staff/profile" element={<ProtectedRoute allowedRoles={['teacher', 'bursar', 'store_keeper', 'school_admin']}><StaffProfile /></ProtectedRoute>} />

      {/* Teacher routes */}
      <Route path="/teacher" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherDashboard /></ProtectedRoute>} />
      <Route path="/teacher/class-dashboard" element={<ProtectedRoute allowedRoles={['teacher']}><ClassTeacherDashboard /></ProtectedRoute>} />
      <Route path="/teacher/results" element={<ProtectedRoute allowedRoles={['teacher']}><ClassTeacherResults /></ProtectedRoute>} />
      <Route path="/teacher/subject-dashboard" element={<ProtectedRoute allowedRoles={['teacher']}><SubjectTeacherDashboard /></ProtectedRoute>} />
      <Route path="/teacher/results/assigned" element={<ProtectedRoute allowedRoles={['teacher']}><AssignedSubjectsUpload /></ProtectedRoute>} />
      <Route path="/teacher/results/upload" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherResultsUpload /></ProtectedRoute>} />
      <Route path="/teacher/view-marks" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherViewMarks /></ProtectedRoute>} />
      <Route path="/teacher/assessment-progress" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherAssessmentProgress /></ProtectedRoute>} />
      <Route path="/teacher/attendance" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherAttendance /></ProtectedRoute>} />
      <Route path="/teacher/homework" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherHomework /></ProtectedRoute>} />
      <Route path="/teacher/upload-papers" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherUploadPapers /></ProtectedRoute>} />
      <Route path="/teacher/analytics" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherAnalytics /></ProtectedRoute>} />
      <Route path="/teacher/students" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherStudents /></ProtectedRoute>} />
      <Route path="/teacher/lesson-plan" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherLessonPlan /></ProtectedRoute>} />
      <Route path="/teacher/my-subjects" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherMySubjects /></ProtectedRoute>} />
      <Route path="/teacher/select-learners" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherSelectMyLearners /></ProtectedRoute>} />
      <Route path="/teacher/timetable" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherTimetable /></ProtectedRoute>} />
      <Route path="/teacher/exam-timetable" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherExamTimetable /></ProtectedRoute>} />
      <Route path="/teacher/change-password" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherChangePassword /></ProtectedRoute>} />
      <Route path="/teacher/profile" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherProfile /></ProtectedRoute>} />
          <Route path="/teacher/refer-and-earn" element={<ProtectedRoute allowedRoles={['teacher']}><ReferAndEarn /></ProtectedRoute>} />
      <Route path="/teacher/curriculum" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherCurriculumNavigator /></ProtectedRoute>} />
      <Route path="/teacher/curriculum-tracker" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherCurriculumTracker /></ProtectedRoute>} />
      <Route path="/teacher/exam-generator" element={<ProtectedRoute allowedRoles={['teacher']}><ExamGeneratorPage /></ProtectedRoute>} />
      <Route path="/teacher/marklist" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherMarklist /></ProtectedRoute>} />
      <Route path="/teacher/class-list" element={<ProtectedRoute allowedRoles={['teacher']}><TeacherClassList /></ProtectedRoute>} />
      {/* Issue 5: DoS can manage assessments - shared Assessments component for teachers */}
      <Route path="/teacher/assessments" element={<ProtectedRoute allowedRoles={['teacher']}><SchoolAdminAssessments /></ProtectedRoute>} />

      {/* Dean of Studies routes - accessible to teachers who are DoS */}
      <Route path="/dean-of-studies" element={<ProtectedRoute allowedRoles={['teacher']} lockTarget="dean_of_studies"><DeanOfStudiesDashboard /></ProtectedRoute>} />
      <Route path="/dean-of-studies/results" element={<ProtectedRoute allowedRoles={['teacher']} lockTarget="dean_of_studies"><DoSResults /></ProtectedRoute>} />
      <Route path="/dean-of-studies/stream-dashboard" element={<ProtectedRoute allowedRoles={['teacher']} lockTarget="dean_of_studies"><StreamDashboard /></ProtectedRoute>} />
      <Route path="/dean-of-studies/combine-exams" element={<ProtectedRoute allowedRoles={['teacher']} lockTarget="dean_of_studies"><CombineExams /></ProtectedRoute>} />
          <Route path="/dean-of-studies/refer-and-earn" element={<ProtectedRoute allowedRoles={['teacher']} lockTarget="dean_of_studies"><ReferAndEarn /></ProtectedRoute>} />

      {/* Student routes */}
      <Route path="/student" element={<ProtectedRoute allowedRoles={['student']}><StudentDashboard /></ProtectedRoute>} />
      <Route path="/student/results" element={<ProtectedRoute allowedRoles={['student']}><StudentResults /></ProtectedRoute>} />
      <Route path="/student/papers" element={<ProtectedRoute allowedRoles={['student']}><StudentPapers /></ProtectedRoute>} />
      <Route path="/student/fees" element={<ProtectedRoute allowedRoles={['student']}><StudentFees /></ProtectedRoute>} />
      <Route path="/student/attendance" element={<ProtectedRoute allowedRoles={['student']}><StudentAttendance /></ProtectedRoute>} />
      <Route path="/student/homework" element={<ProtectedRoute allowedRoles={['student']}><StudentHomework /></ProtectedRoute>} />
      <Route path="/student/report-card" element={<ProtectedRoute allowedRoles={['student']}><StudentReportCard /></ProtectedRoute>} />
      <Route path="/student/change-password" element={<ProtectedRoute allowedRoles={['student']}><StudentChangePassword /></ProtectedRoute>} />
      <Route path="/student/portfolio" element={<ProtectedRoute allowedRoles={['student']}><StudentPortfolio /></ProtectedRoute>} />

      {/* Parent routes */}
      <Route path="/parent" element={<ProtectedRoute allowedRoles={['parent']}><ParentDashboard /></ProtectedRoute>} />
      <Route path="/parent/children" element={<ProtectedRoute allowedRoles={['parent']}><ParentChildren /></ProtectedRoute>} />
      <Route path="/parent/fees" element={<ProtectedRoute allowedRoles={['parent']}><ParentFees /></ProtectedRoute>} />
      <Route path="/parent/conferences" element={<ProtectedRoute allowedRoles={['parent']}><ParentConferences /></ProtectedRoute>} />
      <Route path="/parent/chatbot" element={<ProtectedRoute allowedRoles={['parent']}><ParentChatbot /></ProtectedRoute>} />
      <Route path="/parent/report-card" element={<ProtectedRoute allowedRoles={['parent']}><ParentChildReportCard /></ProtectedRoute>} />
      <Route path="/parent/change-password" element={<ProtectedRoute allowedRoles={['parent']}><ParentChangePassword /></ProtectedRoute>} />
      <Route path="/parent/profile" element={<ProtectedRoute allowedRoles={['parent']}><ParentProfile /></ProtectedRoute>} />
      <Route path="/parent/fee-transcript" element={<ProtectedRoute allowedRoles={['parent']}><ParentFeeTranscript /></ProtectedRoute>} />

      {/* General routes */}
      <Route path="/timetable" element={<ProtectedRoute allowedRoles={['teacher']}><Navigate to="/teacher/timetable" replace /></ProtectedRoute>} />

      {/* Public Pathway Finder route */}
      <Route path="/pathway-finder" element={<PublicRoute><PathwayFinder /></PublicRoute>} />

      {/* Legal pages */}
      <Route path="/privacy" element={<PublicRoute><PrivacyPolicy /></PublicRoute>} />
      <Route path="/terms" element={<PublicRoute><TermsOfService /></PublicRoute>} />
      <Route path="/cookie-policy" element={<PublicRoute><CookiePolicy /></PublicRoute>} />
      <Route path="/data-processing-agreement" element={<PublicRoute><DataProcessingAgreement /></PublicRoute>} />
      <Route path="/confidentiality" element={<PublicRoute><Confidentiality /></PublicRoute>} />
      <Route path="/delete-account" element={<PublicRoute><AccountDeletion /></PublicRoute>} />

      {/* Catch all */}
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <TrialProvider>
          <AppRoutes />
          <PWAInstallBanner />
          <PWAFloatingButton />
          <AIAssistant />
          <Toaster position="top-right" richColors closeButton />
        </TrialProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
