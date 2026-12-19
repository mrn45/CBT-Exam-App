import { useApp } from '../lib/context';
import { isKatrolFeatureEnabled } from '../lib/tokenSettings';
import { Target, Radio, PenTool, Scale, BarChart3, FileSearch } from 'lucide-react';
import { motion } from 'motion/react';
import { TeacherProgressWidget } from './TeacherProgressWidget';

export function PengawasHome({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { user, settings } = useApp();
  const katrolEnabled = isKatrolFeatureEnabled(settings);

  const shortcuts = [
    { id: 'input_cp', label: 'Input Tujuan Pembelajaran', icon: Target, desc: 'Input Tujuan Pembelajaran yang dicapai untuk ujian', color: 'text-blue-600', bg: 'bg-blue-50', hover: 'hover:border-blue-300 hover:shadow-blue-200/50' },
    { id: 'preview_soal', label: 'Preview Soal', icon: FileSearch, desc: 'Lihat pratinjau soal materi yang diajarkan per kelas', color: 'text-indigo-600', bg: 'bg-indigo-50', hover: 'hover:border-indigo-300 hover:shadow-indigo-200/50' },
    { id: 'monitor', label: 'Live Monitor', icon: Radio, desc: 'Pantau progres ujian siswa secara real-time', color: 'text-rose-600', bg: 'bg-rose-50', hover: 'hover:border-rose-300 hover:shadow-rose-200/50' },
    { id: 'koreksi', label: 'Koreksi Essay', icon: PenTool, desc: 'Periksa dan nilai jawaban essay siswa', color: 'text-amber-600', bg: 'bg-amber-50', hover: 'hover:border-amber-300 hover:shadow-amber-200/50' },
    { id: 'pemahaman_siswa', label: 'Pemahaman Siswa', icon: BarChart3, desc: 'Persentase pemahaman soal per kelas dan per materi', color: 'text-violet-600', bg: 'bg-violet-50', hover: 'hover:border-violet-300 hover:shadow-violet-200/50' },
    {
      id: 'katrol_asli',
      label: 'Proses Nilai',
      icon: Scale,
      desc: katrolEnabled ? 'Input nilai harian, tugas & katrol nilai akhir per kelas' : 'Input nilai harian, tugas & proses nilai akhir per kelas',
      color: 'text-teal-600',
      bg: 'bg-teal-50',
      hover: 'hover:border-teal-300 hover:shadow-teal-200/50'
    },
    { id: 'katrol', label: 'Nilai Akhir', icon: Scale, desc: 'Lihat dan ekspor hasil nilai akhir dari menu Proses Nilai', color: 'text-emerald-600', bg: 'bg-emerald-50', hover: 'hover:border-emerald-300 hover:shadow-emerald-200/50' },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="bg-white border border-slate-200 rounded-3xl sm:rounded-[2rem] p-5 sm:p-8 lg:p-10 text-slate-900 relative overflow-hidden flex flex-col justify-center">
        <div className="absolute top-0 right-0 w-64 h-64 bg-violet-400/20 blur-[100px] pointer-events-none rounded-full"></div>
        <div className="absolute bottom-0 left-0 w-48 h-48 bg-fuchsia-400/20 blur-[80px] pointer-events-none rounded-full"></div>
        <h3 className="text-2xl sm:text-3xl font-semibold mb-1.5 sm:mb-2 tracking-tight relative z-10 break-words">Halo, {user?.nama}! 👋</h3>
        <p className="text-slate-500 text-xs sm:text-base max-w-lg relative z-10 leading-relaxed">
          Selamat datang di Dasbor Guru. Pantau progres tugas Anda dan pilih menu pintasan di bawah ini untuk mengelola ujian secara cepat.
        </p>
      </div>

      <TeacherProgressWidget onNavigate={onNavigate} />

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
        {shortcuts.map((s, idx) => {
          const Icon = s.icon;
          return (
            <motion.button
              type="button"
              key={s.id}
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ delay: idx * 0.05 }}
              onClick={() => onNavigate(s.id)}
              className={`bg-white border border-slate-200 p-4 sm:p-6 rounded-2xl sm:rounded-[1.5rem] cursor-pointer smooth-transition shadow-sm flex flex-col items-center text-center group active:scale-[0.98] ${s.hover}`}
            >
              <div className={`w-12 h-12 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center mb-3 sm:mb-4 ${s.bg} ${s.color} group-hover:scale-110 transition-transform duration-300 shrink-0`}>
                <Icon className="w-6 h-6 sm:w-8 sm:h-8" />
              </div>
              <h4 className="text-sm sm:text-lg font-bold text-slate-800 mb-1 sm:mb-2 leading-snug">{s.label}</h4>
              <p className="text-[11px] sm:text-xs text-slate-500 leading-relaxed line-clamp-3">{s.desc}</p>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
