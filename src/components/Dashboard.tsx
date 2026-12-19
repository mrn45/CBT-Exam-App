import { useState, useEffect, useCallback } from 'react';
import { useApp } from '../lib/context';
import { 
  Layers, LogOut, Menu, X, LayoutDashboard, Users,
  GraduationCap, Target, FileText, PieChart, Settings,
  Radio, PenTool, Scale, BookOpen, BarChart3, CreditCard, FileSearch, ClipboardCheck
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { AdminHome } from './AdminHome';
import { StudentHome } from './StudentHome';
import { PengawasHome } from './PengawasHome';
import { GenericView } from './GenericView';
import { SettingsView } from './SettingsView';
import { ExamRoom } from './ExamRoom';
import KatrolNilaiAsli from './KatrolNilaiAsli';
import { PemahamanSiswa } from './PemahamanSiswa';
import { KartuUjianView } from './KartuUjianView';
import { PreviewSoalView } from './PreviewSoalView';
import { AdminTeacherProgressView } from './AdminTeacherProgressView';
import { Ujian } from '../types';

function LiveClock() {
  const [currentTime, setCurrentTime] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="text-xs sm:text-sm font-medium font-mono text-slate-600 bg-white px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full border border-slate-200 flex items-center gap-2 sm:gap-2.5 shrink-0">
      <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse shrink-0" />
      <span>{currentTime.toLocaleTimeString('id-ID')}</span>
    </div>
  );
}

export function Dashboard() {
  const { user, logout } = useApp();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState('home');
  const [settingsDefaultTab, setSettingsDefaultTab] = useState<'umum' | 'backup'>('umum');

  // Exam specific state
  const [activeExam, setActiveExam] = useState<Ujian | null>(null);
  const handleExamComplete = useCallback(() => setActiveExam(null), []);

  const toggleSidebar = () => setIsSidebarOpen(prev => !prev);

  useEffect(() => {
    if (!isSidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSidebarOpen]);
  
  // Lock Dashboard UI when exam is active
  if (activeExam) {
    return <ExamRoom exam={activeExam} onComplete={handleExamComplete} />;
  }

  // Menus configuration
  const menusAdmin = [
    { id: 'home', icon: LayoutDashboard, label: 'Dashboard Admin' },
    { type: 'label', label: 'Master Data' },
    { id: 'data_kelas', icon: Users, label: 'Data Kelas' },
    { id: 'data_mapel', icon: BookOpen, label: 'Mata Pelajaran' },
    { id: 'data_guru', icon: GraduationCap, label: 'Data Guru' },
    { id: 'data_siswa', icon: Users, label: 'Data Siswa' },
    { id: 'data_cp', icon: Target, label: 'Data TP' },
    { type: 'label', label: 'Manajemen Ujian' },
    { id: 'ujian', icon: FileText, label: 'Bank Ujian' },
    { id: 'kartu_ujian', icon: CreditCard, label: 'Kartu Ujian' },
    { id: 'monitor', icon: Radio, label: 'Live Monitor' },
    { id: 'rekap', icon: PieChart, label: 'Rekap Nilai' },
    { id: 'progres_guru', icon: ClipboardCheck, label: 'Progres Tugas Guru' },
    { type: 'label', label: 'Sistem' },
    { id: 'settings', icon: Settings, label: 'Pengaturan' },
  ];

  const menusPengawas = [
    { id: 'home', icon: LayoutDashboard, label: 'Dashboard Pengawas' },
    { type: 'label', label: 'Aktivitas Ujian' },
    { id: 'input_cp', icon: Target, label: 'Input Tujuan Pembelajaran' },
    { id: 'preview_soal', icon: FileSearch, label: 'Preview Soal' },
    { id: 'monitor', icon: Radio, label: 'Live Monitor' },
    { id: 'koreksi', icon: PenTool, label: 'Koreksi Essay' },
    { id: 'pemahaman_siswa', icon: BarChart3, label: 'Pemahaman Siswa' },
    { id: 'katrol_asli', icon: Scale, label: 'Proses Nilai' },
    { id: 'katrol', icon: Scale, label: 'Nilai Akhir' },
  ];

  const menusSiswa = [
    { id: 'home', icon: LayoutDashboard, label: 'Beranda Ujian' },
  ];

  const isTeacherRole = user?.role === 'Pengawas' || user?.role === 'Guru';
  const activeMenus = user?.role === 'Admin' ? menusAdmin : isTeacherRole ? menusPengawas : menusSiswa;

  const mobileBottomNav = user?.role === 'Admin'
    ? [
        { id: 'home', icon: LayoutDashboard, label: 'Beranda' },
        { id: 'data_siswa', icon: Users, label: 'Siswa' },
        { id: 'ujian', icon: FileText, label: 'Ujian' },
        { id: 'monitor', icon: Radio, label: 'Monitor' },
      ]
    : isTeacherRole
      ? [
          { id: 'home', icon: LayoutDashboard, label: 'Beranda' },
          { id: 'monitor', icon: Radio, label: 'Monitor' },
          { id: 'koreksi', icon: PenTool, label: 'Koreksi' },
          { id: 'katrol', icon: Scale, label: 'Nilai' },
        ]
      : [];

  const showMobileBottomNav = mobileBottomNav.length > 0;

  const renderContent = () => {
    switch (activeMenu) {
      case 'home':
        return user?.role === 'Admin' ? (
          <AdminHome
            onOpenBackup={() => {
              setSettingsDefaultTab('backup');
              setActiveMenu('settings');
            }}
          />
        ) : user?.role === 'Siswa' ? (
          <StudentHome onStartExam={setActiveExam} />
        ) : (
          <PengawasHome onNavigate={setActiveMenu} />
        );
      default:
        if (activeMenu === 'settings') return <div className="p-0 md:p-4 w-full flex justify-center"><SettingsView defaultTab={settingsDefaultTab} /></div>;
        if (activeMenu === 'katrol_asli') return <div className="p-0 md:p-4 w-full flex justify-center"><KatrolNilaiAsli /></div>;
        if (activeMenu === 'pemahaman_siswa') return <div className="p-0 md:p-2 w-full flex justify-center"><PemahamanSiswa /></div>;
        if (activeMenu === 'kartu_ujian') return <div className="p-0 md:p-2 print:p-0 w-full flex justify-center"><KartuUjianView /></div>;
        if (activeMenu === 'preview_soal') return <div className="p-0 md:p-2 w-full flex justify-center"><PreviewSoalView /></div>;
        if (activeMenu === 'progres_guru') return <div className="p-0 md:p-2 w-full flex justify-center"><AdminTeacherProgressView /></div>;
        return <div className="p-0 md:p-2 w-full flex justify-center"><GenericView menu={activeMenu} /></div>;
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4 }}
      className="flex app-screen overflow-hidden bg-slate-50 print:block print:h-auto print:overflow-visible print:bg-white"
    >
      
      {/* Mobile Sidebar Overlay */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px] z-40 md:hidden print:hidden"
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <motion.aside 
        aria-label="Menu navigasi utama"
        className={cn(
          "w-[280px] max-w-[85vw] bg-white/95 md:glass-panel border-r border-slate-200 shadow-2xl md:shadow-none fixed md:relative z-50 h-full flex flex-col transition-transform duration-300 ease-out print:hidden",
          isSidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        )}
      >
        <div className="p-5 sm:p-6 flex items-center justify-between md:justify-start gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-violet-600 text-white flex items-center justify-center shadow-[0_0_15px_rgba(139,92,246,0.4)] shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <span className="font-bold text-xl sm:text-2xl text-slate-900 tracking-tight truncate">CBT SMART APP</span>
          </div>
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label="Tutup menu navigasi"
            className="md:hidden text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 w-10 h-10 rounded-full flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 py-3 mx-4 my-1.5 rounded-[1.25rem] bg-slate-50 md:bg-white border border-slate-200 flex items-center gap-3 shrink-0">
          <img 
            src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(user?.nama || 'User')}&backgroundColor=4f46e5`} 
            alt="Avatar"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
            className="w-10 h-10 rounded-full border-2 border-violet-500 object-cover shrink-0 bg-slate-100"
          />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-slate-800 truncate">{user?.nama}</p>
            <p className="text-[10px] font-bold text-violet-500 uppercase tracking-widest truncate">{user?.role}</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3.5 py-3 space-y-1 custom-scrollbar">
          {activeMenus.map((item, idx) => {
            if ('type' in item && item.type === 'label') {
              return (
                <div key={`label-${idx}`} className="px-3 py-2 text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-3 mb-0.5">
                  {item.label}
                </div>
              );
            }
            if ('id' in item && item.id) {
              const Icon = item.icon!;
              const isActive = activeMenu === item.id;
              return (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => {
                    if (item.id === 'settings') setSettingsDefaultTab('umum');
                    setActiveMenu(item.id);
                    setIsSidebarOpen(false);
                  }}
                  className={cn(
                    "w-full min-h-[44px] flex items-center px-3.5 py-2.5 rounded-xl font-medium transition-all duration-200 outline-none text-sm text-left",
                    isActive 
                      ? "bg-violet-600 text-white shadow-[0_4px_12px_rgba(139,92,246,0.3)]"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 bg-transparent"
                  )}
                >
                  <Icon className={cn("w-5 h-5 mr-3 shrink-0", isActive ? "text-violet-100" : "text-slate-500")} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            }
            return null;
          })}
        </nav>

        <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-100 shrink-0">
          <button 
            type="button"
            onClick={logout} 
            className="w-full min-h-[44px] flex items-center justify-center gap-2 bg-rose-50 text-rose-600 hover:bg-rose-100 py-3 rounded-full text-sm font-semibold transition-colors"
          >
            <LogOut className="w-4 h-4" /> Keluar
          </button>
        </div>
      </motion.aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 flex flex-col h-full relative overflow-hidden bg-slate-50 print:block print:h-auto print:overflow-visible print:bg-white">
        <header className="px-3.5 sm:px-6 py-2.5 sm:py-4 flex justify-between items-center gap-2.5 z-30 sticky top-0 shrink-0 h-14 sm:h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/80 md:bg-transparent md:border-b-0 md:backdrop-blur-none print:hidden">
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0 flex-1">
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Buka menu navigasi"
              data-testid="mobile-menu-toggle"
              className="md:hidden text-slate-700 hover:text-slate-900 bg-white border border-slate-200 w-10 h-10 min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center shrink-0 shadow-xs active:scale-95 transition-transform"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="text-base sm:text-xl md:text-2xl font-bold text-slate-900 tracking-tight truncate capitalize">
              {activeMenus.find(m => 'id' in m && m.id === activeMenu)?.label || activeMenu.replace('_', ' ')}
            </h2>
          </div>
          
          <LiveClock />
        </header>

        <div
          className={cn(
            "flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 lg:p-8 custom-scrollbar relative print:overflow-visible print:p-0",
            showMobileBottomNav ? "pb-20 md:pb-8" : "pb-6"
          )}
        >
           <AnimatePresence mode="wait">
             <motion.div
               key={activeMenu}
               initial={{ opacity: 0, y: 10 }}
               animate={{ opacity: 1, y: 0 }}
               exit={{ opacity: 0, y: -10 }}
               transition={{ duration: 0.18 }}
               className="w-full min-w-0"
             >
               {renderContent()}
             </motion.div>
           </AnimatePresence>
        </div>

        {/* Mobile Bottom Quick Navigation Bar */}
        {showMobileBottomNav && (
          <nav
            aria-label="Navigasi cepat mobile"
            data-testid="mobile-bottom-nav"
            className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1.5 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] grid grid-cols-5 items-center shadow-[0_-4px_18px_rgba(15,23,42,0.06)] print:hidden"
          >
            {mobileBottomNav.map(item => {
              const Icon = item.icon;
              const isActive = activeMenu === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveMenu(item.id);
                    setIsSidebarOpen(false);
                  }}
                  className={cn(
                    "min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors",
                    isActive ? "text-violet-600" : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  <div className={cn("p-1 rounded-lg transition-colors", isActive && "bg-violet-50")}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className={cn("text-[10px] leading-none tracking-tight truncate max-w-full", isActive ? "font-bold" : "font-medium")}>
                    {item.label}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Semua Menu"
              className={cn(
                "min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors",
                isSidebarOpen ? "text-violet-600" : "text-slate-500 hover:text-slate-800"
              )}
            >
              <div className={cn("p-1 rounded-lg transition-colors", isSidebarOpen && "bg-violet-50")}>
                <Menu className="w-5 h-5" />
              </div>
              <span className={cn("text-[10px] leading-none tracking-tight", isSidebarOpen ? "font-bold" : "font-medium")}>
                Menu
              </span>
            </button>
          </nav>
        )}
      </main>

    </motion.div>
  );
}
