import { useState, useEffect, useRef, useCallback } from 'react';
import { Ujian } from '../types';
import { useApp } from '../lib/context';
import { api } from '../lib/api';
import { formatTime } from '../lib/utils';
import { toast } from './ui/Toast';
import {
  evaluateViolation,
  inspectExamShortcut,
  MAX_VIOLATION_WARNINGS
} from '../lib/examSecurity';
import {
  getQuestionType,
  parseAnswerOptions,
  toggleComplexOption
} from '../lib/questionTypes';
import {
  FileText,
  Send,
  AlertTriangle,
  Cloud,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Maximize2,
  Check
} from 'lucide-react';
import localforage from 'localforage';

const getEmbedUrl = (url: string) => {
  if (!url) return '';
  if (url.includes('drive.google.com')) {
    const match = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (match && match[1]) {
      return `https://drive.google.com/file/d/${match[1]}/preview`;
    }
  }
  return url;
};

interface SecurityWarningState {
  count: number;
  reason: string;
  isFinalWarning: boolean;
}

export function ExamRoom({ exam, onComplete }: { exam: Ujian; onComplete: () => void }) {
  const { user } = useApp();
  const [timeLeft, setTimeLeft] = useState(exam.durasi * 60);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const answersRef = useRef<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Security violation tracking (hydrated from persisted exam.pelanggaran)
  const initialViolations = Number(exam.pelanggaran) || 0;
  const [violationCount, setViolationCount] = useState<number>(initialViolations);
  const violationCountRef = useRef<number>(initialViolations);
  const lastViolationAtRef = useRef<number>(0);
  const [securityWarning, setSecurityWarning] = useState<SecurityWarningState | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const wasFullscreenRef = useRef<boolean>(false);

  const [unansweredList, setUnansweredList] = useState<number[]>([]);

  // Sync answersRef with answers state
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const tryEnterFullscreen = useCallback(() => {
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {
          // Fullscreen may be blocked by browser policy or iframe; continue smoothly
        });
      }
    } catch {
      // Ignore if unsupported
    }
  }, []);

  const exitFullscreenSafe = useCallback(() => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch {
      // Ignore
    }
  }, []);

  const forceSubmit = useCallback(
    async (
      reason: string = 'Waktu habis, jawaban terkirim otomatis!',
      options?: { terindikasiCurang?: boolean; pelanggaran?: number; alasanPelanggaran?: string }
    ) => {
      if (isSubmittingRef.current) return;
      isSubmittingRef.current = true;
      setSubmitting(true);
      setSecurityWarning(null);
      setShowConfirm(false);

      const isCheating = Boolean(options?.terindikasiCurang);
      const count = options?.pelanggaran ?? violationCountRef.current;
      const alasan = options?.alasanPelanggaran || (isCheating ? reason : '');

      const res = await api.call('submit_ujian', {
        id_ujian: exam.id,
        id_siswa: user?.id_siswa,
        id_kelas: user?.id_kelas,
        jawaban: answersRef.current,
        jml_essay: exam.jml_essay,
        terindikasi_curang: isCheating,
        pelanggaran: count,
        alasan_pelanggaran: alasan
      });

      if (res.success) {
        localforage.removeItem(`exam_${exam.id}_${user?.id_siswa}`);
        if (isCheating && user) {
          api.call('add_activity_log', {
            id_user: user.id || user.username,
            nama_user: user.nama || user.username,
            role: user.role,
            aktivitas: `Ujian "${exam.judul}" dihentikan paksa (Terindikasi Curang - ${count} pelanggaran: ${alasan})`
          });
        }
        exitFullscreenSafe();
        toast(reason, isCheating ? 'error' : 'info');
        onComplete();
      } else {
        isSubmittingRef.current = false;
        toast('Gagal mengumpulkan: ' + res.message, 'error');
        setSubmitting(false);
      }
    },
    [exam.id, exam.jml_essay, exam.judul, user, onComplete, exitFullscreenSafe]
  );

  // Derive questions based strictly on exam structure info
  const pgQuestions = Array.from({ length: exam.jml_soal }, (_, i) => ({
    id: `Soal${i + 1}`,
    nomor: i + 1
  }));
  const essayQuestions = Array.from({ length: exam.jml_essay }, (_, i) => ({
    id: `essay_${i + 1}`,
    nomor: exam.jml_soal + i + 1
  }));

  const options = exam.jml_opsi === 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D', 'E'];
  const totalQuestions = exam.jml_soal + exam.jml_essay;
  const answeredCount = Object.keys(answers).filter(k => answers[k] && answers[k].trim() !== '').length;
  const progressPercent = Math.round((answeredCount / totalQuestions) * 100) || 0;

  const [savingState, setSavingState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // Sync progress and answers auto-save to server real-time with debounce (autosave)
  useEffect(() => {
    if (exam?.id && user?.id_siswa && !isSubmittingRef.current) {
      setSavingState('saving');
      const handler = setTimeout(() => {
        api
          .call('sync_progres', {
            id_ujian: exam.id,
            id_siswa: user.id_siswa,
            terjawab: answeredCount,
            jawaban: answers
          })
          .then(res => {
            if (res && res.force_submit) {
              forceSubmit('Ujian Anda telah dihentikan paksa oleh Pengawas.');
              return;
            }
            if (res && res.success) {
              setSavingState('saved');
            } else {
              setSavingState('error');
            }
          })
          .catch(err => {
            console.warn('Failed to sync progress and auto-save answers:', err);
            setSavingState('error');
          });
      }, 1000);
      return () => clearTimeout(handler);
    }
  }, [answeredCount, answers, exam?.id, user?.id_siswa, forceSubmit]);

  // Poll for proctor force-submit periodically
  useEffect(() => {
    if (!exam?.id || !user?.id_siswa) return;
    const poll = setInterval(() => {
      if (isSubmittingRef.current) return;
      api
        .call('check_progres_status', { id_ujian: exam.id, id_siswa: user.id_siswa })
        .then(res => {
          if (res?.force_submit) {
            forceSubmit('Ujian Anda telah dihentikan paksa oleh Pengawas.');
          }
        })
        .catch(() => {});
    }, 15000);
    return () => clearInterval(poll);
  }, [exam?.id, user?.id_siswa, forceSubmit]);

  // Load cached answers merged with server ones
  useEffect(() => {
    if (exam?.id && user?.id_siswa) {
      const key = `exam_${exam.id}_${user.id_siswa}`;
      const serverVal = exam.jawaban_sementara || {};

      localforage
        .getItem<Record<string, string>>(key)
        .then(cachedVal => {
          const mergedAnswers = { ...serverVal, ...(cachedVal || {}) };
          setAnswers(mergedAnswers);
        })
        .catch(err => {
          console.warn('Failed loading local cache, falling back to server:', err);
          setAnswers(serverVal);
        });
    }
  }, [exam?.id, user?.id_siswa]);

  // Exam countdown timer
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          forceSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [forceSubmit]);

  // Attempt entering fullscreen on exam mount
  useEffect(() => {
    tryEnterFullscreen();
  }, [tryEnterFullscreen]);

  // Anti-cheat Security Lock: Tab switch, New Tab, Minimize, Blur, Shortcuts, Context Menu, Fullscreen Exit
  useEffect(() => {
    const triggerViolation = (reason: string) => {
      if (isSubmittingRef.current) return;

      const evalResult = evaluateViolation({
        currentCount: violationCountRef.current,
        lastViolationAt: lastViolationAtRef.current,
        now: Date.now(),
        reason,
        maxWarnings: MAX_VIOLATION_WARNINGS
      });

      if (evalResult.ignored) return;

      violationCountRef.current = evalResult.nextCount;
      lastViolationAtRef.current = evalResult.timestamp;
      setViolationCount(evalResult.nextCount);

      // Sync violation immediately to Live Monitor Pengawas in Firestore
      if (exam?.id && user?.id_siswa) {
        api
          .call('record_violation', {
            id_ujian: exam.id,
            id_siswa: user.id_siswa,
            pelanggaran: evalResult.nextCount,
            alasan_pelanggaran: reason,
            terindikasi_curang: evalResult.shouldForceSubmit
          })
          .catch(() => {});
      }

      if (evalResult.shouldForceSubmit) {
        forceSubmit(
          `Ujian dihentikan paksa! Anda melanggar aturan keamanan lebih dari ${MAX_VIOLATION_WARNINGS} kali dan tercatat sebagai Terindikasi Curang.`,
          {
            terindikasiCurang: true,
            pelanggaran: evalResult.nextCount,
            alasanPelanggaran: reason
          }
        );
      } else {
        if (user) {
          api
            .call('add_activity_log', {
              id_user: user.id || user.username,
              nama_user: user.nama || user.username,
              role: user.role,
              aktivitas: `Peringatan Keamanan ${evalResult.nextCount}/${MAX_VIOLATION_WARNINGS} pada ujian "${exam.judul}": ${reason}`
            })
            .catch(() => {});
        }
        setSecurityWarning({
          count: evalResult.nextCount,
          reason,
          isFinalWarning: evalResult.nextCount === MAX_VIOLATION_WARNINGS
        });
        toast(
          `Peringatan Keamanan ${evalResult.nextCount}/${MAX_VIOLATION_WARNINGS}: ${reason}`,
          'error'
        );
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        triggerViolation(
          'Terdeteksi berpindah tab, membuka tab baru, atau meminimalkan browser!'
        );
      }
    };

    const handleBlur = () => {
      setTimeout(() => {
        if (document.activeElement && document.activeElement.tagName === 'IFRAME') {
          return;
        }
        if (document.hidden) {
          triggerViolation(
            'Terdeteksi berpindah tab, membuka tab baru, atau meminimalkan browser!'
          );
        } else {
          triggerViolation(
            'Terdeteksi keluar dari jendela ujian atau membuka aplikasi/tab lain!'
          );
        }
      }, 50);
    };

    const handlePageHide = () => {
      triggerViolation('Terdeteksi meminimalkan browser atau meninggalkan halaman ujian!');
    };

    const handleFullscreenChange = () => {
      const nowFullscreen = Boolean(document.fullscreenElement);
      setIsFullscreen(nowFullscreen);
      if (nowFullscreen) {
        wasFullscreenRef.current = true;
      } else if (wasFullscreenRef.current && !isSubmittingRef.current) {
        triggerViolation('Terdeteksi keluar dari mode Layar Penuh (Fullscreen) saat ujian!');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const check = inspectExamShortcut({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey
      });
      if (check.blocked) {
        e.preventDefault();
        e.stopPropagation();
        if (check.countsAsViolation) {
          triggerViolation(check.reason);
        } else {
          toast(check.reason, 'warning');
        }
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      toast('Klik kanan dinonaktifkan selama ujian berlangsung.', 'warning');
    };

    const handleClipboard = (e: ClipboardEvent) => {
      e.preventDefault();
      toast('Salin/tempel tidak diperbolehkan selama ujian.', 'warning');
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isSubmittingRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleClipboard);
    document.addEventListener('cut', handleClipboard);
    document.addEventListener('paste', handleClipboard);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleClipboard);
      document.removeEventListener('cut', handleClipboard);
      document.removeEventListener('paste', handleClipboard);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [exam.id, exam.judul, user, forceSubmit]);

  const handleAnswer = (id: string, val: string) => {
    setAnswers(prev => {
      const updated = { ...prev, [id]: val };
      if (exam?.id && user?.id_siswa) {
        localforage
          .setItem(`exam_${exam.id}_${user.id_siswa}`, updated)
          .catch(err => console.warn(err));
      }
      return updated;
    });
  };

  const handleToggleComplexAnswer = (id: string, opt: string) => {
    setAnswers(prev => {
      const nextVal = toggleComplexOption(prev[id], opt);
      const updated = { ...prev, [id]: nextVal };
      if (exam?.id && user?.id_siswa) {
        localforage
          .setItem(`exam_${exam.id}_${user.id_siswa}`, updated)
          .catch(err => console.warn(err));
      }
      return updated;
    });
  };

  const handleSubmit = async () => {
    const timeUsed = exam.durasi * 60 - timeLeft;
    const minTime = (Number(exam.min_kumpul) || 0) * 60;

    if (timeUsed < minTime) {
      toast(
        `Belum mencapai batas minimal waktu kumpul (${formatTime(minTime - timeUsed)} lagi)`,
        'warning'
      );
      return;
    }

    const unanswered: number[] = [];
    pgQuestions.forEach(q => {
      if (!answers[q.id] || answers[q.id].trim() === '') unanswered.push(q.nomor);
    });
    essayQuestions.forEach(q => {
      if (!answers[q.id] || answers[q.id].trim() === '') unanswered.push(q.nomor);
    });
    setUnansweredList(unanswered);

    setShowConfirm(true);
  };

  const confirmSubmit = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setShowConfirm(false);
    setSubmitting(true);
    const res = await api.call('submit_ujian', {
      id_ujian: exam.id,
      id_siswa: user?.id_siswa,
      id_kelas: user?.id_kelas,
      jawaban: answers,
      jml_essay: exam.jml_essay,
      terindikasi_curang: false,
      pelanggaran: violationCountRef.current
    });
    if (res.success) {
      localforage.removeItem(`exam_${exam.id}_${user?.id_siswa}`);
      exitFullscreenSafe();
      toast('Lembar jawaban berhasil dikumpulkan', 'success');
      onComplete();
    } else {
      isSubmittingRef.current = false;
      toast('Gagal mengumpulkan: ' + res.message, 'error');
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-50 flex flex-col lg:flex-row gap-2 lg:gap-4 p-2 lg:p-4 overflow-hidden select-none">
      {/* PDF View */}
      <div className="w-full h-[45vh] lg:h-auto lg:flex-1 lg:flex-[3] bg-slate-50 rounded-2xl border border-slate-200 shadow-none flex flex-col overflow-hidden shrink-0">
        <div className="bg-white border-b border-slate-200 text-slate-900 px-3 sm:px-4 py-2.5 sm:py-3 flex justify-between items-center gap-2 shrink-0">
          <span className="font-semibold text-xs sm:text-sm flex items-center shrink-0">
            <FileText className="w-4 h-4 text-violet-500 mr-2" /> NASKAH SOAL
          </span>
          <div className="flex items-center gap-2 min-w-0">
            <div className="text-[10px] sm:text-xs bg-slate-100 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg border border-slate-200 text-slate-500 truncate max-w-[150px] sm:max-w-[260px]">
              {exam.judul}
            </div>
            {!isFullscreen && (
              <button
                type="button"
                onClick={tryEnterFullscreen}
                title="Aktifkan Layar Penuh"
                className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold bg-violet-50 text-violet-700 hover:bg-violet-100 border border-violet-200 px-2.5 py-1.5 rounded-lg transition-colors shrink-0 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" /> Layar Penuh
              </button>
            )}
          </div>
        </div>
        <div className="flex-1 bg-slate-50 flex items-center justify-center p-1.5 sm:p-2 relative overflow-hidden">
          {(() => {
            const targetPdf =
              exam.link_soal_kelas && user?.id_kelas && exam.link_soal_kelas[user.id_kelas]
                ? exam.link_soal_kelas[user.id_kelas]
                : exam.file_pdf;
            return (
              <iframe
                src={getEmbedUrl(targetPdf)}
                className="w-full h-full bg-white rounded-xl shadow-inner border-0"
                title="Naskah Soal"
              />
            );
          })()}
        </div>
      </div>

      {/* Control Panel & LJK */}
      <div className="flex-1 w-full lg:w-[420px] lg:flex-none bg-white rounded-2xl border border-slate-200 shadow-none flex flex-col overflow-hidden relative shrink-0">
        <div className="bg-white border-b border-slate-200 text-slate-900 p-3 sm:p-5 shrink-0 flex flex-col gap-3 sm:gap-3.5 relative z-10 sticky top-0">
          {/* Anti-Cheat Security Status Bar */}
          <div
            data-testid="exam-security-status"
            className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
              violationCount === 0
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : violationCount >= MAX_VIOLATION_WARNINGS
                  ? 'bg-rose-50 border-rose-300 text-rose-700 animate-pulse'
                  : 'bg-amber-50 border-amber-300 text-amber-800'
            }`}
          >
            <span className="flex items-center gap-1.5 truncate">
              {violationCount === 0 ? (
                <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600" />
              )}
              <span>Mode Keamanan Aktif</span>
            </span>
            <span className="font-mono font-bold shrink-0">
              Peringatan: {violationCount}/{MAX_VIOLATION_WARNINGS}
            </span>
          </div>

          <div className="flex justify-between items-center">
            <div>
              <h4 className="font-semibold text-violet-500 tracking-tight text-base sm:text-lg">
                LJK DIGITAL
              </h4>
              <div className="flex items-center gap-1.5 text-[10px] mt-0.5 text-slate-400">
                {savingState === 'saving' && (
                  <>
                    <RefreshCw className="w-3 h-3 text-violet-400 animate-spin" />
                    <span className="font-medium text-slate-400">Menyimpan...</span>
                  </>
                )}
                {savingState === 'saved' && (
                  <>
                    <Cloud className="w-3 h-3 text-emerald-500" />
                    <span className="font-semibold text-emerald-600">Simpan cloud aktif</span>
                  </>
                )}
                {savingState === 'error' && (
                  <>
                    <AlertTriangle className="w-3 h-3 text-red-500 animate-pulse" />
                    <span className="font-semibold text-red-500 font-mono">Auto-save error</span>
                  </>
                )}
                {savingState === 'idle' && (
                  <>
                    <Cloud className="w-3 h-3 text-slate-400" />
                    <span>Auto-save cloud aktif</span>
                  </>
                )}
              </div>
            </div>
            <div
              className={`px-3 sm:px-4 py-1 sm:py-1.5 rounded-xl font-mono text-base sm:text-lg font-bold border ${
                timeLeft < 300
                  ? 'bg-red-500/20 text-red-500 border-red-500/50 animate-pulse'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {formatTime(timeLeft)}
            </div>
          </div>

          <div className="flex flex-col gap-1.5 sm:gap-2">
            <div className="flex justify-between text-[10px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wider">
              <span>Progres</span>
              <span>
                {answeredCount} / {totalQuestions} Terjawab
              </span>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-2 sm:h-2.5 shadow-inner overflow-hidden">
              <div
                className="bg-violet-500 h-2 sm:h-2.5 rounded-full smooth-transition"
                style={{ width: `${progressPercent}%` }}
              ></div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            className="w-full bg-violet-600 text-white font-medium py-2 sm:py-3 rounded-xl flex justify-center items-center gap-2 hover:bg-violet-700 btn-touch text-sm sm:text-base transition-colors"
          >
            {submitting ? (
              'Memproses...'
            ) : (
              <>
                <Send className="w-4 h-4" /> Kumpulkan Jawaban
              </>
            )}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 custom-scrollbar bg-slate-50 relative shadow-inner">
          <div className="space-y-3">
            {/* PG & PG Kompleks */}
            {pgQuestions.map(q => {
              const jenisSoal = getQuestionType(exam, q.nomor, user?.id_kelas);
              const isComplex = jenisSoal === 'PG_KOMPLEKS';
              const selectedList = parseAnswerOptions(answers[q.id]);

              if (isComplex) {
                return (
                  <div
                    key={q.id}
                    className="bg-white p-3 sm:p-3.5 rounded-2xl border border-indigo-200/80 shadow-none flex flex-col gap-2.5 hover:border-indigo-400 smooth-transition"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold bg-indigo-50 border border-indigo-200 px-2 sm:px-3 py-1 rounded-xl text-xs text-center shrink-0 text-indigo-700">
                          No. {q.nomor}
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-indigo-600/10 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-md">
                          PG Kompleks
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {selectedList.length > 0 ? `Dipilih: ${selectedList.join(', ')}` : 'Pilih lebih dari 1'}
                      </span>
                    </div>
                    <div className="flex gap-1.5 sm:gap-2 flex-wrap justify-around sm:justify-start">
                      {options.map(opt => {
                        const isChecked = selectedList.includes(opt);
                        return (
                          <label key={opt} className="relative cursor-pointer flex group">
                            <input
                              type="checkbox"
                              name={`${q.id}_${opt}`}
                              value={opt}
                              className="sr-only"
                              checked={isChecked}
                              onChange={() => handleToggleComplexAnswer(q.id, opt)}
                            />
                            <div
                              className={`h-8 sm:h-9 px-3 rounded-xl border flex items-center justify-center gap-1.5 font-bold text-xs sm:text-sm smooth-transition ${
                                isChecked
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 group-hover:border-indigo-400'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${
                                  isChecked
                                    ? 'bg-white/20 border-white text-white'
                                    : 'bg-white border-slate-300 text-transparent'
                                }`}
                              >
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              </span>
                              <span>{opt}</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={q.id}
                  className="bg-white p-3 sm:p-3.5 rounded-2xl border border-slate-200 shadow-none flex items-center gap-3 sm:gap-4 hover:border-violet-500 smooth-transition"
                >
                  <span className="font-semibold bg-slate-200 border border-slate-200 px-2 sm:px-3 py-1.5 rounded-xl text-xs w-14 sm:w-16 text-center shrink-0 text-slate-700">
                    No. {q.nomor}
                  </span>
                  <div className="flex gap-1.5 sm:gap-2 flex-wrap flex-1 justify-around sm:justify-start">
                    {options.map(opt => (
                      <label key={opt} className="relative cursor-pointer flex group">
                        <input
                          type="radio"
                          name={q.id}
                          value={opt}
                          className="absolute opacity-0 w-0 h-0 radio-ljk"
                          checked={answers[q.id] === opt}
                          onChange={() => handleAnswer(q.id, opt)}
                        />
                        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full border border-slate-200 flex items-center justify-center font-bold text-xs sm:text-sm group-hover:border-violet-500 smooth-transition bg-slate-50 text-slate-500">
                          {opt}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}

            {/* Essay */}
            {essayQuestions.map(q => (
              <div
                key={q.id}
                className="bg-white p-3 sm:p-4 rounded-2xl border border-slate-200 shadow-none mb-3"
              >
                <span className="font-semibold bg-violet-500/10 text-violet-400 border border-violet-500/20 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[10px] sm:text-xs inline-block">
                  Essay No. {q.nomor}
                </span>
                <textarea
                  className="w-full h-24 sm:h-28 bg-slate-50 border border-slate-200 mt-3 sm:mt-4 p-2.5 sm:p-3 rounded-xl font-medium text-xs sm:text-sm text-slate-700 outline-none focus:border-violet-500 focus:bg-white resize-none custom-scrollbar smooth-transition select-text"
                  placeholder="Ketik jawaban essay di sini..."
                  value={answers[q.id] || ''}
                  onChange={e => handleAnswer(q.id, e.target.value)}
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Prominent Security Warning Modal (Violations 1..3) */}
      {securityWarning && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/75"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="security-warning-title"
        >
          <div className="bg-white border-2 border-rose-300 rounded-3xl p-6 sm:p-8 w-full max-w-md shadow-2xl text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-9 h-9" />
            </div>

            <div>
              <span className="inline-block text-xs font-extrabold uppercase tracking-widest bg-rose-100 text-rose-700 px-3 py-1 rounded-full mb-2">
                Peringatan Keamanan {securityWarning.count} / {MAX_VIOLATION_WARNINGS}
                {securityWarning.isFinalWarning ? ' (Terakhir!)' : ''}
              </span>
              <h3 id="security-warning-title" className="text-xl font-bold text-slate-900">
                Aktivitas Tidak Diizinkan Terdeteksi
              </h3>
            </div>

            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-sm text-rose-800 font-medium leading-relaxed">
              {securityWarning.reason}
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Siswa dilarang membuka tab baru, berpindah jendela, atau meminimalkan browser selama ujian berlangsung.{' '}
              <strong className="text-rose-700">
                Jika melanggar lebih dari {MAX_VIOLATION_WARNINGS} kali, pengerjaan soal akan dipaksa selesai otomatis dengan status TERINDIKASI CURANG pada Live Monitor Pengawas.
              </strong>
            </p>

            <button
              type="button"
              onClick={() => {
                setSecurityWarning(null);
                tryEnterFullscreen();
              }}
              className="w-full py-3 px-6 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm transition-colors cursor-pointer shadow-md"
            >
              Saya Mengerti, Lanjutkan Ujian
            </button>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60">
          <div className="bg-white border border-slate-200 rounded-3xl p-8 w-full max-w-sm shadow-2xl overflow-hidden relative text-center">
            <div className="w-16 h-16 bg-amber-100 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 mb-2">
              {unansweredList.length > 0 ? 'Ada Soal Kosong!' : 'Selesai Ujian?'}
            </h3>
            <div className="text-sm text-slate-500 mb-8 mt-2">
              {unansweredList.length > 0 ? (
                <div className="text-left bg-red-50 p-3 rounded-xl border border-red-100">
                  <p className="mb-2 text-red-600 font-semibold text-center">
                    Terdapat {unansweredList.length} soal yang belum dijawab!
                  </p>
                  <p className="text-xs text-red-500 text-center mb-1">Nomor soal:</p>
                  <p className="font-mono text-sm text-center text-red-700 font-bold overflow-hidden text-ellipsis px-2 max-h-20 custom-scrollbar overflow-y-auto">
                    {unansweredList.join(', ')}
                  </p>
                  <p className="text-xs text-center text-slate-500 mt-4">
                    Apakah Anda yakin tetap ingin mengumpulkan?
                  </p>
                </div>
              ) : (
                'Pastikan semua jawaban LJK sudah terisi dengan benar. LJK akan disubmit dan tidak dapat diubah lagi.'
              )}
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                className="flex-1 px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl btn-touch transition-colors text-sm"
                disabled={submitting}
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={confirmSubmit}
                className="flex-1 px-4 py-3 bg-violet-600 hover:bg-violet-700 text-white font-semibold rounded-xl btn-touch transition-colors shadow-lg text-sm"
                disabled={submitting}
              >
                Tetap Kumpulkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Auto Submit Warning Header */}
      {timeLeft <= 10 && timeLeft > 0 && !showConfirm && (
        <div className="fixed top-8 left-1/2 -translate-x-1/2 z-[70] bg-red-600 text-white px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-4 animate-pulse pointer-events-none border-2 border-red-400">
          <AlertTriangle className="w-8 h-8 opacity-90" />
          <div className="flex flex-col items-start gap-0.5">
            <p className="text-[10px] sm:text-xs font-bold uppercase tracking-widest opacity-90">
              Auto Kumpul
            </p>
            <p className="text-xl sm:text-3xl font-black">{timeLeft} Detik</p>
          </div>
        </div>
      )}
    </div>
  );
}
