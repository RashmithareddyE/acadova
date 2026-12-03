import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute, PublicOnlyRoute } from './components/RouteGuards';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Register from './pages/Register';
import AcademicPage from './pages/AcademicPage';
import AttendancePage from './pages/AttendancePage';
import StudyPlannerPage from './pages/StudyPlannerPage';
import OrganizerPage from './pages/OrganizerPage';
import NotesPage from './pages/NotesPage';
import CopilotPage from './pages/CopilotPage';
import { ImportProvider } from './context/ImportContext';
import MobileBottomNav from './components/MobileBottomNav';
import MobileDrawer from './components/MobileDrawer';
import PwaUpdateBanner from './components/PwaUpdateBanner';
import SplashScreen from './components/SplashScreen';

export default function App() {
  return (
    <ImportProvider>
      <SplashScreen />
      <Routes>
        <Route element={<PublicOnlyRoute />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/subjects" element={<AcademicPage resource="subjects" />} />
          <Route path="/timetable" element={<AcademicPage resource="timetable" />} />
          <Route path="/calendar" element={<AcademicPage resource="calendar" />} />
          <Route path="/exams" element={<AcademicPage resource="exams" />} />
          <Route path="/syllabus" element={<AcademicPage resource="syllabus" />} />
          <Route path="/attendance" element={<AttendancePage />} />
          <Route path="/study-planner" element={<StudyPlannerPage />} />
          <Route path="/organizer" element={<OrganizerPage />} />
          <Route path="/notes" element={<NotesPage />} />
          <Route path="/copilot" element={<CopilotPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
      <MobileDrawer />
      <MobileBottomNav />
      <PwaUpdateBanner />
    </ImportProvider>
  );
}
