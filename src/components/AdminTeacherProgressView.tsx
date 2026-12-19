import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Clock,
  GraduationCap,
  RefreshCw,
  Scale,
  Search,
  Target,
  Users,
  X
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  computeAllTeachersTaskProgress,
  ProgressGuruRecord,
  ProgressKelasRecord,
  ProgressMapelRecord,
  ProgressNilaiRecord,
  ProgressSiswaRecord,
  ProgressTPRecord,
  ProgressUjianRecord,
  TeacherProgressRow
} from '../lib/teacherProgress';

type StatusFilter = 'all' | 'complete' | 'incomplete';

export function AdminTeacherProgressView() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [guruList, setGuruList] = useState<ProgressGuruRecord[]>([]);
  const [kelasList, setKelasList] = useState<ProgressKelasRecord[]>([]);
  const [mapelList, setMapelList] = useState<ProgressMapelRecord[]>([]);
  const [siswaList, setSiswaList] = useState<ProgressSiswaRecord[]>([]);
  const [ujianList, setUjianList] = useState<ProgressUjianRecord[]>([]);
  const [nilaiList, setNilaiList] = useState<ProgressNilaiRecord[]>([]);
  const [tpList, setTpList] = useState<ProgressTPRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedTeacher, setSelectedTeacher] = useState<TeacherProgressRow | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const loadData = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setRefreshing(true);
      api.invalidateCache();
    } else {
      setLoading(true);
    }
    setErrorMsg(null);
    try {
      const [guruRes, kelasRes, mapelRes, siswaRes, ujianRes, nilaiRes, tpRes] = await Promise.all([
        api.call('get_guru'),
        api.call('get_kelas'),
        api.call('get_mapel'),
        api.call('get_siswa'),
        api.call('get_ujian'),
        api.call('get_rekap'),
        api.call('get_all_cp')
      ]);

      setGuruList(guruRes.data || []);
      setKelasList(kelasRes.data || []);
      setMapelList(mapelRes.data || []);
      setSiswaList(siswaRes.data || []);
      setUjianList(ujianRes.data || []);
      setNilaiList(nilaiRes.data || []);
      setTpList(tpRes.data || []);
    } catch (err: any) {
      console.error('Gagal memuat progres tugas guru (Admin):', err);
      setErrorMsg('Gagal memuat data progres tugas guru dari database.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  useEffect(() => {
    if (!selectedTeacher) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedTeacher(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedTeacher]);

  const progressData = useMemo(
    () =>
      computeAllTeachersTaskProgress({
        guruList,
        kelasList,
        mapelList,
        siswaList,
        ujianList,
        nilaiList,
        tpList
      }),
    [guruList, kelasList, mapelList, siswaList, ujianList, nilaiList, tpList]
  );

  // Keep selectedTeacher synced if user triggers Refresh while modal is open
  const activeModalTeacher = useMemo(() => {
    if (!selectedTeacher) return null;
    return progressData.rows.find((r) => r.guruId === selectedTeacher.guruId) || selectedTeacher;
  }, [selectedTeacher, progressData.rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return progressData.rows.filter((row) => {
      if (statusFilter === 'complete' && !row.summary.isAllComplete) return false;
      if (statusFilter === 'incomplete' && row.summary.isAllComplete) return false;
      if (!q) return true;

      const haystack = [
        row.nama,
        row.username,
        row.nip,
        ...row.kelasLabels,
        ...row.mapelLabels
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [progressData.rows, searchQuery, statusFilter]);

  const openTeacherDetail = (row: TeacherProgressRow) => {
    setExpandedKeys({});
    setSelectedTeacher(row);
  };

  return (
    <div className="w-full max-w-6xl space-y-4 sm:space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
              Progres Tugas Guru
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
              Pantau capaian input Tujuan Pembelajaran (TP) per kelas dan penilaian seluruh siswa. Klik nama guru untuk melihat detail lengkap.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => loadData(true)}
          disabled={loading || refreshing}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Menyegarkan...' : 'Segarkan'}</span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4" data-testid="admin-teacher-progress-kpis">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Guru</span>
            <GraduationCap className="w-4 h-4 text-slate-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">
            {loading ? '—' : progressData.totalTeachers}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Guru terdaftar</p>
        </div>

        <div className="bg-white border border-emerald-200/80 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Selesai 100%</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-emerald-600 tabular-nums">
            {loading ? '—' : progressData.completedTeachers}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">TP & nilai lengkap</p>
        </div>

        <div className="bg-white border border-amber-200/80 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Belum Lengkap</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-amber-600 tabular-nums">
            {loading ? '—' : progressData.totalTeachers - progressData.completedTeachers}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Masih dalam progres</p>
        </div>

        <div className="bg-white border border-violet-200/80 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-violet-700">Rata-Rata</span>
            <ClipboardCheck className="w-4 h-4 text-violet-500" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-violet-700 tabular-nums">
            {loading ? '—' : `${progressData.averageOverallPercent}%`}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Capaian seluruh guru</p>
        </div>
      </div>

      {/* Main Content Card */}
      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl shadow-xs overflow-hidden">
        {/* Search & Status Filters */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama guru, mata pelajaran, atau kelas..."
              aria-label="Cari guru"
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 outline-none focus:bg-white focus:border-violet-500 transition-colors"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter status progres guru">
            {(
              [
                { id: 'all', label: `Semua (${progressData.totalTeachers})` },
                { id: 'complete', label: `Selesai 100% (${progressData.completedTeachers})` },
                {
                  id: 'incomplete',
                  label: `Belum Lengkap (${progressData.totalTeachers - progressData.completedTeachers})`
                }
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer border ${
                    active
                      ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        {loading ? (
          <div className="p-5 sm:p-6 space-y-3" data-testid="admin-teacher-progress-loading">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-20 bg-slate-50 border border-slate-100 rounded-2xl animate-pulse"
              />
            ))}
          </div>
        ) : errorMsg ? (
          <div className="p-6 sm:p-10 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
            <p className="text-sm font-semibold text-rose-700">{errorMsg}</p>
            <button
              type="button"
              onClick={() => loadData(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Coba Lagi
            </button>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <GraduationCap className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-600">
              {progressData.totalTeachers === 0
                ? 'Belum ada data guru terdaftar.'
                : 'Tidak ada guru yang cocok dengan pencarian atau filter.'}
            </p>
          </div>
        ) : (
          <div
            data-testid="admin-teacher-progress-list"
            className="divide-y divide-slate-100"
          >
            {filteredRows.map((row) => {
              const { summary } = row;
              const isComplete = summary.isAllComplete;
              const hasAssignments = summary.hasAssignments;

              return (
                <button
                  key={row.guruId}
                  type="button"
                  data-testid={`admin-teacher-row-${row.guruId}`}
                  onClick={() => openTeacherDetail(row)}
                  className="w-full text-left p-4 sm:px-6 sm:py-4 hover:bg-slate-50/90 transition-colors cursor-pointer group flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
                >
                  {/* Teacher Info */}
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0 lg:w-[36%]">
                    <div
                      className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center font-bold text-sm shrink-0 ${
                        isComplete
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-violet-50 text-violet-700 border border-violet-200'
                      }`}
                    >
                      {row.nama.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-violet-700 transition-colors truncate">
                          {row.nama}
                        </span>
                        {isComplete ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            Selesai
                          </span>
                        ) : !hasAssignments ? (
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 border border-slate-200 shrink-0">
                            Belum Diatur
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {hasAssignments ? (
                          <>
                            <span className="font-medium text-slate-600">
                              {row.mapelLabels.join(', ')}
                            </span>
                            {row.kelasLabels.length > 0 && (
                              <span> • Kelas {row.kelasLabels.join(', ')}</span>
                            )}
                          </>
                        ) : (
                          'Penugasan mengajar belum diatur'
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Two Pillar Stats */}
                  <div className="grid grid-cols-2 gap-2.5 lg:w-[34%]">
                    <div className="bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
                      <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500 mb-0.5">
                        <span className="inline-flex items-center gap-1 truncate">
                          <Users className="w-3 h-3 text-violet-600 shrink-0" />
                          Penilaian
                        </span>
                        <span className="font-bold text-slate-800 tabular-nums">
                          {summary.grading.percent}%
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {summary.grading.completedStudents}/{summary.grading.totalStudents} siswa
                      </p>
                    </div>

                    <div className="bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
                      <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500 mb-0.5">
                        <span className="inline-flex items-center gap-1 truncate">
                          <Target className="w-3 h-3 text-blue-600 shrink-0" />
                          Input TP
                        </span>
                        <span className="font-bold text-slate-800 tabular-nums">
                          {summary.tp.percent}%
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {summary.tp.completedTargets}/{summary.tp.totalTargets} kelas
                      </p>
                    </div>
                  </div>

                  {/* Overall Bar + Chevron */}
                  <div className="flex items-center gap-3 lg:w-[26%] shrink-0">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium text-slate-500">Total Progres</span>
                        <span
                          className={`font-extrabold tabular-nums ${
                            isComplete ? 'text-emerald-600' : 'text-violet-700'
                          }`}
                        >
                          {summary.overallPercent}%
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isComplete
                              ? 'bg-emerald-500'
                              : 'bg-gradient-to-r from-violet-600 to-indigo-500'
                          }`}
                          style={{ width: `${summary.overallPercent}%` }}
                        />
                      </div>
                    </div>

                    <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-violet-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Teacher Detail Modal */}
      <AnimatePresence>
        {activeModalTeacher && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/55 backdrop-blur-[2px]"
            onClick={() => setSelectedTeacher(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="admin-teacher-detail-title"
              data-testid="admin-teacher-detail-modal"
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3
                      id="admin-teacher-detail-title"
                      className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate"
                    >
                      {activeModalTeacher.nama}
                    </h3>
                    <span
                      data-testid="admin-modal-overall-percent"
                      className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full tabular-nums border ${
                        activeModalTeacher.summary.isAllComplete
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-violet-50 text-violet-700 border-violet-200'
                      }`}
                    >
                      Total {activeModalTeacher.summary.overallPercent}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {activeModalTeacher.username ? `@${activeModalTeacher.username}` : 'Detail progres tugas guru'}
                    {activeModalTeacher.nip ? ` • NIP ${activeModalTeacher.nip}` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedTeacher(null)}
                  aria-label="Tutup detail progres guru"
                  className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 custom-scrollbar">
                {/* Two Pillar Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div
                    data-testid="admin-modal-grading"
                    className="bg-slate-50/90 border border-slate-200 rounded-2xl p-4"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                        <Scale className="w-3.5 h-3.5 text-violet-600" />
                        Penilaian Siswa
                      </span>
                      <span
                        data-testid="admin-modal-grading-percent"
                        className={`text-xl font-extrabold tabular-nums ${
                          activeModalTeacher.summary.grading.isComplete
                            ? 'text-emerald-600'
                            : 'text-violet-700'
                        }`}
                      >
                        {activeModalTeacher.summary.grading.percent}%
                      </span>
                    </div>

                    <div className="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden mb-2.5">
                      <div
                        className={`h-full rounded-full ${
                          activeModalTeacher.summary.grading.isComplete
                            ? 'bg-emerald-500'
                            : 'bg-violet-600'
                        }`}
                        style={{ width: `${activeModalTeacher.summary.grading.percent}%` }}
                      />
                    </div>

                    <p className="text-xs font-semibold text-slate-800">
                      {activeModalTeacher.summary.grading.completedStudents} dari{' '}
                      {activeModalTeacher.summary.grading.totalStudents} siswa sudah dinilai
                    </p>
                    {!activeModalTeacher.summary.grading.isComplete &&
                      activeModalTeacher.summary.grading.totalStudents > 0 && (
                        <p className="text-[11px] text-slate-500 mt-1">
                          {activeModalTeacher.summary.grading.awaitingInputStudents} menunggu input nilai •{' '}
                          {activeModalTeacher.summary.grading.notTestedStudents} belum ujian
                        </p>
                      )}
                  </div>

                  <div
                    data-testid="admin-modal-tp"
                    className="bg-slate-50/90 border border-slate-200 rounded-2xl p-4"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                        <Target className="w-3.5 h-3.5 text-blue-600" />
                        Input TP
                      </span>
                      <span
                        data-testid="admin-modal-tp-percent"
                        className={`text-xl font-extrabold tabular-nums ${
                          activeModalTeacher.summary.tp.isComplete
                            ? 'text-emerald-600'
                            : 'text-blue-600'
                        }`}
                      >
                        {activeModalTeacher.summary.tp.percent}%
                      </span>
                    </div>

                    <div className="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden mb-2.5">
                      <div
                        className={`h-full rounded-full ${
                          activeModalTeacher.summary.tp.isComplete
                            ? 'bg-emerald-500'
                            : 'bg-blue-500'
                        }`}
                        style={{ width: `${activeModalTeacher.summary.tp.percent}%` }}
                      />
                    </div>

                    <p className="text-xs font-semibold text-slate-800">
                      {activeModalTeacher.summary.tp.completedTargets} dari{' '}
                      {activeModalTeacher.summary.tp.totalTargets} kelas sudah input TP
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Total {activeModalTeacher.summary.tp.totalTpEntries} Tujuan Pembelajaran tersimpan
                    </p>
                  </div>
                </div>

                {/* Per-Kelas & Mapel Breakdown */}
                <div data-testid="admin-modal-breakdown" className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Rincian Per Kelas & Mata Pelajaran
                  </h4>

                  {activeModalTeacher.summary.assignments.length === 0 ? (
                    <div className="text-center py-6 px-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-500">
                      Guru ini belum memiliki penugasan kelas dan mata pelajaran pada Data Guru.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {activeModalTeacher.summary.assignments.map((item) => (
                        <div
                          key={item.key}
                          className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="px-2 py-0.5 rounded-lg bg-violet-50 text-violet-700 border border-violet-200 text-xs font-bold shrink-0">
                                Kelas {item.kelasNama}
                              </span>
                              <span className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                                {item.mapelNama}
                              </span>
                            </div>
                            {item.isComplete ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md shrink-0">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                100%
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md shrink-0">
                                Belum Lengkap
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                            <div className="bg-slate-50 rounded-xl px-3 py-2">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-slate-500 font-medium">Penilaian Siswa</span>
                                <span className="font-bold text-slate-800 tabular-nums">
                                  {item.gradingPercent}% ({item.gradedStudents}/{item.totalStudents})
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    item.gradingPercent === 100 ? 'bg-emerald-500' : 'bg-violet-500'
                                  }`}
                                  style={{ width: `${item.gradingPercent}%` }}
                                />
                              </div>
                            </div>

                            <div className="bg-slate-50 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                              <span className="text-slate-500 font-medium">Input TP</span>
                              {item.hasTp ? (
                                <span className="font-bold text-emerald-700 tabular-nums">
                                  100% ({item.tpCount} TP)
                                </span>
                              ) : (
                                <span className="font-bold text-rose-600 tabular-nums">
                                  0% (Belum Input)
                                </span>
                              )}
                            </div>
                          </div>

                          {item.ungradedStudentNames.length > 0 && (
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedKeys((prev) => ({
                                    ...prev,
                                    [item.key]: !prev[item.key]
                                  }))
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-violet-700 transition-colors cursor-pointer"
                              >
                                {expandedKeys[item.key] ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                                {expandedKeys[item.key]
                                  ? 'Sembunyikan daftar siswa belum dinilai'
                                  : `Lihat ${item.ungradedStudentNames.length} siswa belum dinilai`}
                              </button>

                              {expandedKeys[item.key] && (
                                <div className="mt-2 flex flex-wrap gap-1.5 bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                                  {item.ungradedStudentNames.map((nama, idx) => (
                                    <span
                                      key={`${item.key}-${idx}`}
                                      className="text-[11px] font-medium text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded-md"
                                    >
                                      {nama}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
