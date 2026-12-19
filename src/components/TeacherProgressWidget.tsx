import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  AlertCircle,
  RefreshCw,
  Scale,
  Target,
  Users,
  X,
  ArrowRight
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  computeTeacherTaskProgress,
  ProgressKelasRecord,
  ProgressMapelRecord,
  ProgressNilaiRecord,
  ProgressSiswaRecord,
  ProgressTPRecord,
  ProgressUjianRecord
} from '../lib/teacherProgress';

interface TeacherProgressWidgetProps {
  onNavigate: (path: string) => void;
}

export function TeacherProgressWidget({ onNavigate }: TeacherProgressWidgetProps) {
  const { user } = useApp();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const [kelasList, setKelasList] = useState<ProgressKelasRecord[]>([]);
  const [mapelList, setMapelList] = useState<ProgressMapelRecord[]>([]);
  const [siswaList, setSiswaList] = useState<ProgressSiswaRecord[]>([]);
  const [ujianList, setUjianList] = useState<ProgressUjianRecord[]>([]);
  const [nilaiList, setNilaiList] = useState<ProgressNilaiRecord[]>([]);
  const [tpList, setTpList] = useState<ProgressTPRecord[]>([]);

  const loadProgressData = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      if (forceRefresh) {
        api.invalidateCache();
      }
      const [kelasRes, mapelRes, siswaRes, ujianRes, nilaiRes, tpRes] = await Promise.all([
        api.call('get_kelas'),
        api.call('get_mapel'),
        api.call('get_siswa'),
        api.call('get_ujian'),
        api.call('get_rekap'),
        api.call('get_all_cp')
      ]);

      setKelasList(kelasRes.data || []);
      setMapelList(mapelRes.data || []);
      setSiswaList(siswaRes.data || []);
      setUjianList(ujianRes.data || []);
      setNilaiList(nilaiRes.data || []);
      setTpList(tpRes.data || []);
    } catch (err: any) {
      console.error('Gagal memuat progres tugas guru:', err);
      setErrorMsg('Gagal memuat data progres tugas guru.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProgressData(false);
  }, [loadProgressData]);

  useEffect(() => {
    if (!detailOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailOpen]);

  const summary = useMemo(
    () =>
      computeTeacherTaskProgress({
        mengajar: user?.mengajar,
        fallbackKelasId: user?.id_kelas,
        fallbackMapelId: user?.id_mapel,
        kelasList,
        mapelList,
        siswaList,
        ujianList,
        nilaiList,
        tpList
      }),
    [user?.mengajar, user?.id_kelas, user?.id_mapel, kelasList, mapelList, siswaList, ujianList, nilaiList, tpList]
  );

  if (loading) {
    return (
      <div
        data-testid="teacher-progress-loading"
        className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-xs animate-pulse"
      >
        <div className="flex items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-slate-100" />
            <div className="space-y-2">
              <div className="h-4 w-40 bg-slate-100 rounded-md" />
              <div className="h-3 w-56 bg-slate-100 rounded-md" />
            </div>
          </div>
          <div className="h-8 w-16 bg-slate-100 rounded-xl" />
        </div>
        <div className="h-3 w-full bg-slate-100 rounded-full" />
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-rose-700">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span className="text-xs sm:text-sm font-medium">{errorMsg}</span>
        </div>
        <button
          type="button"
          onClick={() => loadProgressData(true)}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition-colors cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Muat Ulang
        </button>
      </div>
    );
  }

  const isComplete = summary.isAllComplete;

  return (
    <>
      <button
        type="button"
        data-testid="teacher-progress-card"
        onClick={() => setDetailOpen(true)}
        className={`w-full text-left bg-white border rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-xs transition-all duration-200 cursor-pointer group active:scale-[0.995] ${
          isComplete
            ? 'border-emerald-200 hover:border-emerald-300 hover:shadow-md hover:shadow-emerald-100/70'
            : 'border-slate-200 hover:border-violet-300 hover:shadow-md hover:shadow-violet-100/70'
        }`}
      >
        <div className="flex items-start sm:items-center justify-between gap-3 mb-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                isComplete
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-violet-50 text-violet-600'
              }`}
            >
              {isComplete ? (
                <CheckCircle2 className="w-6 h-6" />
              ) : (
                <ClipboardCheck className="w-6 h-6" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
                  Progres Tugas Guru
                </h4>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                    isComplete
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-violet-50 text-violet-700 border-violet-200'
                  }`}
                >
                  {isComplete ? 'Selesai' : 'Klik untuk Detail'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                {isComplete
                  ? 'Penilaian seluruh siswa dan input TP di semua kelas sudah lengkap.'
                  : 'Gabungan progres penilaian siswa dan input Tujuan Pembelajaran.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span
              data-testid="teacher-progress-overall-percent"
              className={`text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums ${
                isComplete ? 'text-emerald-600' : 'text-violet-700'
              }`}
            >
              {summary.overallPercent}%
            </span>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-violet-600 group-hover:translate-x-0.5 transition-all" />
          </div>
        </div>

        {/* Overall Progress Bar */}
        <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden mb-3.5">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              isComplete
                ? 'bg-emerald-500'
                : 'bg-gradient-to-r from-violet-600 to-indigo-500'
            }`}
            style={{ width: `${summary.overallPercent}%` }}
          />
        </div>

        {/* Concise inline breakdown */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
            <span className="flex items-center gap-1.5 font-medium text-slate-600">
              <Users className="w-3.5 h-3.5 text-violet-600 shrink-0" />
              Penilaian Siswa
            </span>
            <span className="font-bold text-slate-800 tabular-nums">
              {summary.grading.percent}%{' '}
              <span className="font-normal text-slate-500">
                ({summary.grading.completedStudents}/{summary.grading.totalStudents})
              </span>
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
            <span className="flex items-center gap-1.5 font-medium text-slate-600">
              <Target className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              Input TP
            </span>
            <span className="font-bold text-slate-800 tabular-nums">
              {summary.tp.percent}%{' '}
              <span className="font-normal text-slate-500">
                ({summary.tp.completedTargets}/{summary.tp.totalTargets} kelas)
              </span>
            </span>
          </div>
        </div>
      </button>

      {/* Focused Detail Modal */}
      <AnimatePresence>
        {detailOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/55 backdrop-blur-[2px]"
            onClick={() => setDetailOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="teacher-progress-modal-title"
              data-testid="teacher-progress-modal"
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
                      id="teacher-progress-modal-title"
                      className="text-base sm:text-lg font-bold text-slate-900 tracking-tight"
                    >
                      Progres Tugas Guru
                    </h3>
                    <span
                      data-testid="modal-overall-percent"
                      className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full tabular-nums border ${
                        isComplete
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-violet-50 text-violet-700 border-violet-200'
                      }`}
                    >
                      Total {summary.overallPercent}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Rincian progres penilaian siswa dan input Tujuan Pembelajaran (TP) per kelas.
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => loadProgressData(true)}
                    aria-label="Segarkan data progres"
                    className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailOpen(false)}
                    aria-label="Tutup detail progres"
                    className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 custom-scrollbar">
                {/* Two Focused Pillar Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Penilaian Siswa */}
                  <div
                    data-testid="progress-detail-grading"
                    className="bg-slate-50/90 border border-slate-200 rounded-2xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                          <Scale className="w-3.5 h-3.5 text-violet-600" />
                          Penilaian Siswa
                        </span>
                        <span
                          data-testid="progress-grading-percent"
                          className={`text-xl font-extrabold tabular-nums ${
                            summary.grading.isComplete ? 'text-emerald-600' : 'text-violet-700'
                          }`}
                        >
                          {summary.grading.percent}%
                        </span>
                      </div>

                      <div className="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden mb-2.5">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            summary.grading.isComplete ? 'bg-emerald-500' : 'bg-violet-600'
                          }`}
                          style={{ width: `${summary.grading.percent}%` }}
                        />
                      </div>

                      <p className="text-xs font-semibold text-slate-800">
                        {summary.grading.completedStudents} dari {summary.grading.totalStudents} siswa sudah dinilai
                      </p>
                      {!summary.grading.isComplete && summary.grading.totalStudents > 0 && (
                        <p className="text-[11px] text-slate-500 mt-1">
                          {summary.grading.awaitingInputStudents} menunggu input nilai •{' '}
                          {summary.grading.notTestedStudents} belum ujian
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setDetailOpen(false);
                        onNavigate('katrol_asli');
                      }}
                      className="w-full py-2 px-3 rounded-xl bg-white hover:bg-violet-50 border border-slate-200 hover:border-violet-300 text-xs font-semibold text-violet-700 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      Buka Proses Nilai
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Input Tujuan Pembelajaran */}
                  <div
                    data-testid="progress-detail-tp"
                    className="bg-slate-50/90 border border-slate-200 rounded-2xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                          <Target className="w-3.5 h-3.5 text-blue-600" />
                          Input TP
                        </span>
                        <span
                          data-testid="progress-tp-percent"
                          className={`text-xl font-extrabold tabular-nums ${
                            summary.tp.isComplete ? 'text-emerald-600' : 'text-blue-600'
                          }`}
                        >
                          {summary.tp.percent}%
                        </span>
                      </div>

                      <div className="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden mb-2.5">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            summary.tp.isComplete ? 'bg-emerald-500' : 'bg-blue-500'
                          }`}
                          style={{ width: `${summary.tp.percent}%` }}
                        />
                      </div>

                      <p className="text-xs font-semibold text-slate-800">
                        {summary.tp.completedTargets} dari {summary.tp.totalTargets} kelas sudah input TP
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Total {summary.tp.totalTpEntries} Tujuan Pembelajaran tersimpan
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setDetailOpen(false);
                        onNavigate('input_cp');
                      }}
                      className="w-full py-2 px-3 rounded-xl bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-xs font-semibold text-blue-700 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      Buka Input TP
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Per-Kelas Breakdown */}
                <div data-testid="progress-detail-breakdown" className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Rincian Per Kelas & Mata Pelajaran
                  </h4>

                  {summary.assignments.length === 0 ? (
                    <div className="text-center py-6 px-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-500">
                      Belum ada penugasan kelas dan mata pelajaran untuk akun guru ini.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {summary.assignments.map((item) => (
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
    </>
  );
}
