import { useState, useEffect, useRef, useCallback } from 'react';
import { Ujian } from '../types';
import { useApp } from '../lib/context';
import { api } from '../lib/api';
import { formatTime } from '../lib/utils';
import { toast } from './ui/Toast';
import {
  evaluateViolation,
  inspectExamShortcut,
  isMobileExamDevice,
  classifyMobileVisibilityReturn,
  isSuspiciousMobileSplitScreen,
  isTextEntryElement,
  shouldIgnoreSecurityEventDuringEssay,
  MAX_VIOLATION_WARNINGS
} from '../lib/examSecurity';
import { mergeSavedAnswers } from '../lib/forceFinish';
import {
  getQuestionType,
  parseAnswerOptions,
  toggleComplexOption
} from '../lib/questionTypes';
import {
  resolveExamDurations,
  resolveExamStartTime,
  computeExamTimerState
} from '../lib/examTimer';
import {
  FileText,
  Send,
  AlertTriangle,
  Cloud,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Maximize2,
  Check,
  Clock
} from 'lucide-react';
import localforage from 'localforage';
import {
  safeLocalStorageGet,
  safeLocalStorageSet,
  safeLocalStorageRemove,
  enterFullscreenCompat,
  exitFullscreenCompat,
  getFullscreenElementCompat,
  addFullscreenChangeListener
} from '../lib/browserCompat';
import { toPdfEmbedUrl } from '../lib/soalPreview';

const getEmbedUrl = (url: string) => toPdfEmbedUrl(url);

interface SecurityWarningState {
  count: number;
  reason: string;
  isFinalWarning: boolean;
}

export function ExamRoom({ exam, onComplete }: { exam: Ujian; onComplete: () => void }) {
  const { user } = useApp();
  const studentId = user?.id_siswa || user?.id;
  const { durasiMenit, minKumpulMenit } = resolveExamDurations(exam);
  const startStorageKey = exam?.id && studentId ? `exam_started_at_${exam.id}_${studentId}` : '';

  const [startedAt] = useState<number>(() => {
    const cached = startStorageKey ? safeLocalStorageGet(startStorageKey) : null;
    const resolved = resolveExamStartTime({
      progresStartedAt: exam.started_at,
      cachedStartedAt: cached,
      now: Date.now()
    });
    if (startStorageKey) safeLocalStorageSet(startStorageKey, String(resolved));
    return resolved;
  });

  const [timerState, setTimerState] = useState(() =>
    computeExamTimerState({
      startedAt,
      now: Date.now(),
      durasiMenit,
      minKumpulMenit
    })
  );
  const timeLeft = timerState.timeLeftSec;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [answersHydrated, setAnswersHydrated] = useState(false);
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
  const isEssayFocusedRef = useRef<boolean>(false);
  const lastEssayInteractionAtRef = useRef<number>(0);

  const [unansweredList, setUnansweredList] = useState<number[]>([]);

  // Sync answersRef with answers state
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const tryEnterFullscreen = useCallback(() => {
    enterFullscreenCompat();
  }, []);

  const exitFullscreenSafe = useCallback(() => {
    exitFullscreenCompat();
  }, []);

  const forceSubmit = useCallback(
    async (
      reason: string = 'Waktu habis, jawaban terkirim otomatis!',
      options?: { terindikasiCurang?: boolean; dipaksaSelesai?: boolean; pelanggaran?: number; alasanPelanggaran?: string }
    ) => {
      if (isSubmittingRef.current) return;
      isSubmittingRef.current = true;
      setSubmitting(true);
      setSecurityWarning(null);
      setShowConfirm(false);

      const isCheating = Boolean(options?.terindikasiCurang);
      const isDipaksaSelesai = Boolean(options?.dipaksaSelesai);
      const count = options?.pelanggaran ?? violationCountRef.current;
      const alasan = options?.alasanPelanggaran || (isCheating ? reason : '');

      try {
        const res = await api.call('submit_ujian', {
          id_ujian: exam.id,
          id_siswa: studentId,
          id_kelas: user?.id_kelas,
          jawaban: answersRef.current,
          jml_essay: Number(exam.jml_essay) || 0,
          terindikasi_curang: isCheating,
          dipaksa_selesai: isDipaksaSelesai,
          pelanggaran: count,
          alasan_pelanggaran: alasan
        });

        if (res.success) {
          localforage.removeItem(`exam_${exam.id}_${studentId}`).catch(() => {});
          if (startStorageKey) safeLocalStorageRemove(startStorageKey);
          if (isCheating && user) {
            api.call('add_activity_log', {
              id_user: studentId || user.username,
              nama_user: user.nama || user.username,
              role: user.role,
              aktivitas: `Ujian "${exam.judul}" dihentikan paksa (Terindikasi Curang - ${count} pelanggaran: ${alasan})`
            }).catch(() => {});
          }
          exitFullscreenSafe();
          toast(reason, isCheating ? 'error' : 'info');
          onComplete();
        } else {
          isSubmittingRef.current = false;
          toast('Gagal mengumpulkan: ' + res.message, 'error');
          setSubmitting(false);
        }
      } catch (err: any) {
        isSubmittingRef.current = false;
        toast('Gagal mengumpulkan: ' + (err?.message || 'Koneksi bermasalah, silakan coba lagi.'), 'error');
        setSubmitting(false);
      }
    },
    [exam.id, exam.jml_essay, exam.judul, user, studentId, startStorageKey, onComplete, exitFullscreenSafe]
  );

  const forceSubmitRef = useRef(forceSubmit);
  useEffect(() => {
    forceSubmitRef.current = forceSubmit;
  }, [forceSubmit]);

  const safeJmlSoal = Math.max(0, Number(exam.jml_soal) || 0);
  const safeJmlEssay = Math.max(0, Number(exam.jml_essay) || 0);
  const safeJmlOpsi = Number(exam.jml_opsi) === 5 ? 5 : 4;

  // Derive questions based strictly on exam structure info
  const pgQuestions = Array.from({ length: safeJmlSoal }, (_, i) => ({
    id: `Soal${i + 1}`,
    nomor: i + 1
  }));
  const essayQuestions = Array.from({ length: safeJmlEssay }, (_, i) => ({
    id: `essay_${i + 1}`,
    nomor: safeJmlSoal + i + 1
  }));

  const options = safeJmlOpsi === 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D', 'E'];
  const totalQuestions = safeJmlSoal + safeJmlEssay;
  const answeredCount = Object.keys(answers).filter(k => answers[k] && answers[k].trim() !== '').length;
  const progressPercent = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) || 0 : 0;

  const [savingState, setSavingState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // Sync progress and answers auto-save to server real-time with debounce (autosave)
  useEffect(() => {
    if (exam?.id && studentId && answersHydrated && !isSubmittingRef.current) {
      setSavingState('saving');
      const handler = setTimeout(() => {
        api
          .call('sync_progres', {
            id_ujian: exam.id,
            id_siswa: studentId,
            terjawab: answeredCount,
            total_soal: totalQuestions,
            jawaban: answers,
            pelanggaran: violationCountRef.current,
            started_at: startedAt
          })
          .then(res => {
            if (res && res.force_submit) {
              forceSubmitRef.current(
                'Ujian Anda telah diselesaikan paksa oleh Pengawas. Seluruh jawaban tersimpan telah dikirim.',
                { dipaksaSelesai: true }
              );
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
      }, 2500);
      return () => clearTimeout(handler);
    }
  }, [answeredCount, answers, answersHydrated, totalQuestions, exam?.id, studentId, startedAt]);

  // Listen to single progress document for instant proctor force-submit + 60s fallback heal check
  useEffect(() => {
    if (!exam?.id || !studentId || !answersHydrated) return;
    let cancelled = false;
    let unsub: (() => void) | null = null;
    api
      .subscribe('get_progres_doc', { id_ujian: exam.id, id_siswa: studentId }, progDoc => {
        if (cancelled || !progDoc || isSubmittingRef.current) return;
        const st = String(progDoc.status || '').toLowerCase();
        if (progDoc.force_submit || progDoc.dipaksa_selesai || st === 'dipaksa selesai') {
          forceSubmitRef.current(
            'Ujian Anda telah diselesaikan paksa oleh Pengawas. Seluruh jawaban tersimpan telah dikirim.',
            { dipaksaSelesai: true }
          );
        }
      })
      .then(u => {
        if (cancelled) {
          if (typeof u === 'function') u();
          return;
        }
        if (typeof u === 'function') unsub = u;
      })
      .catch(() => {});

    const poll = setInterval(() => {
      if (cancelled || isSubmittingRef.current) return;
      const currentAnswers = answersRef.current;
      const currentAnsweredCount = Object.keys(currentAnswers).filter(
        k => currentAnswers[k] && currentAnswers[k].trim() !== ''
      ).length;
      api
        .call('check_progres_status', {
          id_ujian: exam.id,
          id_siswa: studentId,
          terjawab: currentAnsweredCount,
          total_soal: totalQuestions,
          jawaban: currentAnswers,
          pelanggaran: violationCountRef.current,
          started_at: startedAt
        })
        .then(res => {
          if (res?.force_submit) {
            forceSubmitRef.current(
              'Ujian Anda telah diselesaikan paksa oleh Pengawas. Seluruh jawaban tersimpan telah dikirim.',
              { dipaksaSelesai: true }
            );
          }
        })
        .catch(() => {});
    }, 60000);
    return () => {
      cancelled = true;
      if (typeof unsub === 'function') unsub();
      clearInterval(poll);
    };
  }, [exam?.id, studentId, answersHydrated, totalQuestions, startedAt]);

  // Load cached answers merged with server ones
  useEffect(() => {
    if (exam?.id && studentId) {
      const key = `exam_${exam.id}_${studentId}`;
      const serverVal = exam.jawaban_sementara || {};

      localforage
        .getItem<Record<string, string>>(key)
        .then(cachedVal => {
          const mergedAnswers = mergeSavedAnswers(serverVal, cachedVal);
          answersRef.current = mergedAnswers;
          setAnswers(mergedAnswers);
          setAnswersHydrated(true);
        })
        .catch(err => {
          console.warn('Failed loading local cache, falling back to server:', err);
          answersRef.current = serverVal;
          setAnswers(serverVal);
          setAnswersHydrated(true);
        });
    } else {
      setAnswersHydrated(true);
    }
  }, [exam?.id, studentId]);

  // Synchronized wall-clock countdown for both remaining exam time & minimum submit time
  useEffect(() => {
    const syncClock = () => {
      const next = computeExamTimerState({
        startedAt,
        now: Date.now(),
        durasiMenit,
        minKumpulMenit
      });

      setTimerState(prev =>
        prev.elapsedSec === next.elapsedSec &&
        prev.timeLeftSec === next.timeLeftSec &&
        prev.minSubmitRemainingSec === next.minSubmitRemainingSec
          ? prev
          : next
      );

      if (next.isTimeUp && !isSubmittingRef.current) {
        forceSubmitRef.current();
      }
    };

    syncClock();
    const timer = setInterval(syncClock, 250);
    const handleWakeSync = () => {
      if (!document.hidden) syncClock();
    };
    document.addEventListener('visibilitychange', handleWakeSync);
    window.addEventListener('focus', syncClock);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleWakeSync);
      window.removeEventListener('focus', syncClock);
    };
  }, [startedAt, durasiMenit, minKumpulMenit]);

  // Attempt entering fullscreen on exam mount
  useEffect(() => {
    tryEnterFullscreen();
  }, [tryEnterFullscreen]);

  // Screen Wake Lock: keep student's phone screen awake while reading exam questions
  useEffect(() => {
    let wakeLockSentinel: { release: () => Promise<void> } | null = null;
    let disposed = false;

    const acquireWakeLock = async () => {
      if (disposed || document.hidden) return;
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock && typeof nav.wakeLock.request === 'function') {
          wakeLockSentinel = await nav.wakeLock.request('screen');
        }
      } catch {
        // Wake Lock may be unsupported or require a user gesture; silently ignore
      }
    };

    acquireWakeLock();

    const handleReacquire = () => {
      if (!document.hidden && !wakeLockSentinel) {
        acquireWakeLock();
      }
    };

    const handleVisibleReacquire = () => {
      if (!document.hidden) {
        acquireWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibleReacquire);
    window.addEventListener('pointerdown', handleReacquire, { passive: true });
    window.addEventListener('touchstart', handleReacquire, { passive: true });

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibleReacquire);
      window.removeEventListener('pointerdown', handleReacquire);
      window.removeEventListener('touchstart', handleReacquire);
      if (wakeLockSentinel) {
        wakeLockSentinel.release().catch(() => {});
        wakeLockSentinel = null;
      }
    };
  }, []);

  // Anti-cheat Security Lock: Tab switch, New Tab, Minimize, Blur, Split-Screen, Shortcuts, Context Menu, Fullscreen Exit
  // Mobile screen sleep / auto-off is exempted from cheating detection while keeping all other protections active.
  useEffect(() => {
    const isMobile = isMobileExamDevice({
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      maxTouchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
      hasCoarsePointer:
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(pointer: coarse)').matches
          : false
    });

    // Track user interactions & mobile hidden lifecycle to distinguish phone sleep vs active tab/app switch
    let lastInteractionAt = Date.now();
    let mobileHiddenAt: number | null = null;
    let mobileIdleBeforeHideMs = 0;
    let mobileWasFrozen = false;
    let mobileHeartbeatTicks = 0;
    let mobileMaxTickGapMs = 0;
    let mobileLastTickAt = Date.now();
    let mobileHeartbeatId: ReturnType<typeof setInterval> | null = null;
    let baselineWidth = window.innerWidth;
    let baselineHeight = window.innerHeight;

    const stopMobileHeartbeat = () => {
      if (mobileHeartbeatId !== null) {
        clearInterval(mobileHeartbeatId);
        mobileHeartbeatId = null;
      }
    };

    const markUserInteraction = () => {
      lastInteractionAt = Date.now();
    };

    const isInEssayContext = () =>
      shouldIgnoreSecurityEventDuringEssay({
        isEssayFocused:
          isEssayFocusedRef.current ||
          isTextEntryElement(document.activeElement as HTMLInputElement | null),
        lastEssayInteractionAt: lastEssayInteractionAtRef.current,
        now: Date.now()
      });

    const handleEditableFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLInputElement | null;
      if (isTextEntryElement(target)) {
        isEssayFocusedRef.current = true;
        lastEssayInteractionAtRef.current = Date.now();
        markUserInteraction();
      }
    };

    const handleEditableFocusOut = (e: FocusEvent) => {
      const target = e.target as HTMLInputElement | null;
      if (isTextEntryElement(target)) {
        isEssayFocusedRef.current = false;
        lastEssayInteractionAtRef.current = Date.now();
      }
    };

    const handleEditableInput = (e: Event) => {
      const target = e.target as HTMLInputElement | null;
      if (isTextEntryElement(target)) {
        isEssayFocusedRef.current = true;
        lastEssayInteractionAtRef.current = Date.now();
        markUserInteraction();
      }
    };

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
      if (exam?.id && studentId) {
        const currentAnswers = answersRef.current;
        const currentAnsweredCount = Object.keys(currentAnswers).filter(
          k => currentAnswers[k] && currentAnswers[k].trim() !== ''
        ).length;
        api
          .call('record_violation', {
            id_ujian: exam.id,
            id_siswa: studentId,
            pelanggaran: evalResult.nextCount,
            alasan_pelanggaran: reason,
            terindikasi_curang: evalResult.shouldForceSubmit,
            terjawab: currentAnsweredCount,
            total_soal: totalQuestions,
            jawaban: currentAnswers,
            started_at: startedAt
          })
          .catch(() => {});
      }

      if (evalResult.shouldForceSubmit) {
        forceSubmitRef.current(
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
              id_user: studentId || user.username,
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

    const handleFreeze = () => {
      if (isMobile) {
        mobileWasFrozen = true;
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (!isMobile) {
          triggerViolation(
            'Terdeteksi berpindah tab, membuka tab baru, atau meminimalkan browser!'
          );
          return;
        }

        // On mobile: defer evaluation until screen/tab returns so genuine phone sleep is not misclassified as cheating
        const now = Date.now();
        mobileHiddenAt = now;
        mobileIdleBeforeHideMs = now - lastInteractionAt;
        mobileWasFrozen = false;
        mobileHeartbeatTicks = 0;
        mobileMaxTickGapMs = 0;
        mobileLastTickAt = now;

        stopMobileHeartbeat();
        mobileHeartbeatId = setInterval(() => {
          const tickNow = Date.now();
          const gap = tickNow - mobileLastTickAt;
          if (gap > mobileMaxTickGapMs) {
            mobileMaxTickGapMs = gap;
          }
          mobileLastTickAt = tickNow;
          if (document.hidden) {
            mobileHeartbeatTicks += 1;
          }
        }, 1000);
      } else if (isMobile && mobileHiddenAt !== null) {
        const now = Date.now();
        const finalGap = now - mobileLastTickAt;
        if (finalGap > mobileMaxTickGapMs) {
          mobileMaxTickGapMs = finalGap;
        }
        stopMobileHeartbeat();

        const hiddenDurationMs = now - mobileHiddenAt;
        const result = classifyMobileVisibilityReturn({
          hiddenDurationMs,
          idleBeforeHideMs: mobileIdleBeforeHideMs,
          heartbeatTicksWhileHidden: mobileHeartbeatTicks,
          maxTickGapMs: mobileMaxTickGapMs,
          wasFrozen: mobileWasFrozen
        });

        mobileHiddenAt = null;
        mobileWasFrozen = false;
        lastInteractionAt = now;

        if (result.isScreenSleep) {
          toast('Layar HP kembali aktif. Mode sleep tidak dihitung sebagai pelanggaran.', 'info');
        } else {
          triggerViolation(result.reason);
        }
      }
    };

    const handleBlur = () => {
      if (isMobile) {
        // On mobile, screen dim/lock, soft keyboard, low-battery popups, and calls trigger blur without cheating;
        // genuine tab/app switching is caught via visibilitychange & split-screen detection.
        return;
      }
      setTimeout(() => {
        const activeEl = document.activeElement as HTMLInputElement | null;
        if (activeEl && activeEl.tagName === 'IFRAME') {
          return;
        }
        // Never flag blur caused by IME/emoji/spellcheck/touch-keyboard popups while answering essays
        if (!document.hidden && (isTextEntryElement(activeEl) || isInEssayContext())) {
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

    const handlePageHide = (e: PageTransitionEvent) => {
      // On mobile (especially iOS Safari), locking the screen fires pagehide with persisted=true
      if (isMobile && e.persisted) return;
      if (isMobile) return;
      triggerViolation('Terdeteksi meminimalkan browser atau meninggalkan halaman ujian!');
    };

    const handleResize = () => {
      if (!isMobile || document.hidden) return;
      const isTextInputFocused = isTextEntryElement(document.activeElement as HTMLInputElement | null);
      const isEssayInteracting = isInEssayContext();
      const currentWidth = window.innerWidth;
      const currentHeight = window.innerHeight;

      // Update baseline when rotating portrait <-> landscape cleanly
      const wasPortrait = baselineHeight >= baselineWidth;
      const isPortrait = currentHeight >= currentWidth;
      if (wasPortrait !== isPortrait) {
        baselineWidth = currentWidth;
        baselineHeight = currentHeight;
        return;
      }

      if (
        isSuspiciousMobileSplitScreen({
          initialWidth: baselineWidth,
          initialHeight: baselineHeight,
          currentWidth,
          currentHeight,
          isTextInputFocused,
          isEssayInteracting
        })
      ) {
        triggerViolation('Terdeteksi menggunakan mode layar terbagi (Split-Screen) saat ujian!');
      } else if (!isTextInputFocused && !isEssayInteracting && (currentWidth > baselineWidth || currentHeight > baselineHeight)) {
        baselineWidth = Math.max(baselineWidth, currentWidth);
        baselineHeight = Math.max(baselineHeight, currentHeight);
      }
    };

    const handleFullscreenChange = () => {
      const nowFullscreen = Boolean(getFullscreenElementCompat());
      setIsFullscreen(nowFullscreen);
      if (nowFullscreen) {
        wasFullscreenRef.current = true;
      } else if (wasFullscreenRef.current && !isSubmittingRef.current) {
        // Ignore fullscreen exit caused by mobile screen turning off
        if (isMobile && document.hidden) return;
        // Ignore fullscreen exit automatically triggered by mobile/tablet soft keyboard when tapping/typing essay
        if (isInEssayContext()) {
          wasFullscreenRef.current = false;
          return;
        }
        triggerViolation('Terdeteksi keluar dari mode Layar Penuh (Fullscreen) saat ujian!');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      markUserInteraction();
      const targetEl = e.target as HTMLInputElement | null;
      const isTextInput =
        isTextEntryElement(targetEl) ||
        isTextEntryElement(document.activeElement as HTMLInputElement | null);
      if (isTextInput) {
        isEssayFocusedRef.current = true;
        lastEssayInteractionAtRef.current = Date.now();
      }
      const check = inspectExamShortcut({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        isTextInput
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
      const targetEl = e.target as HTMLInputElement | null;
      // Allow normal mobile/desktop cursor placement & typo selection inside essay textarea
      if (isTextEntryElement(targetEl)) {
        lastEssayInteractionAtRef.current = Date.now();
        return;
      }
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

    const removeFullscreenListeners = addFullscreenChangeListener(handleFullscreenChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('freeze', handleFreeze);
    document.addEventListener('focusin', handleEditableFocusIn, true);
    document.addEventListener('focusout', handleEditableFocusOut, true);
    document.addEventListener('input', handleEditableInput, true);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('touchstart', markUserInteraction, { capture: true, passive: true });
    window.addEventListener('pointerdown', markUserInteraction, { capture: true, passive: true });
    window.addEventListener('scroll', markUserInteraction, { capture: true, passive: true });
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleClipboard);
    document.addEventListener('cut', handleClipboard);
    document.addEventListener('paste', handleClipboard);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      stopMobileHeartbeat();
      removeFullscreenListeners();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('freeze', handleFreeze);
      document.removeEventListener('focusin', handleEditableFocusIn, true);
      document.removeEventListener('focusout', handleEditableFocusOut, true);
      document.removeEventListener('input', handleEditableInput, true);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('touchstart', markUserInteraction, true);
      window.removeEventListener('pointerdown', markUserInteraction, true);
      window.removeEventListener('scroll', markUserInteraction, true);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleClipboard);
      document.removeEventListener('cut', handleClipboard);
      document.removeEventListener('paste', handleClipboard);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [exam.id, exam.judul, user, studentId, totalQuestions, startedAt]);

  const handleAnswer = (id: string, val: string) => {
    setAnswers(prev => {
      const updated = { ...prev, [id]: val };
      if (exam?.id && studentId) {
        localforage
          .setItem(`exam_${exam.id}_${studentId}`, updated)
          .catch(err => console.warn(err));
      }
      return updated;
    });
  };

  const handleToggleComplexAnswer = (id: string, opt: string) => {
    setAnswers(prev => {
      const nextVal = toggleComplexOption(prev[id], opt);
      const updated = { ...prev, [id]: nextVal };
      if (exam?.id && studentId) {
        localforage
          .setItem(`exam_${exam.id}_${studentId}`, updated)
          .catch(err => console.warn(err));
      }
      return updated;
    });
  };

  const handleSubmit = async () => {
    const liveTimer = computeExamTimerState({
      startedAt,
      now: Date.now(),
      durasiMenit,
      minKumpulMenit
    });

    if (!liveTimer.canSubmit) {
      toast(
        `Belum mencapai batas minimal waktu kumpul (${formatTime(liveTimer.minSubmitRemainingSec)} lagi)`,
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
    try {
      const res = await api.call('submit_ujian', {
        id_ujian: exam.id,
        id_siswa: studentId,
        id_kelas: user?.id_kelas,
        jawaban: answers,
        jml_essay: safeJmlEssay,
        terindikasi_curang: false,
        pelanggaran: violationCountRef.current
      });
      if (res.success) {
        localforage.removeItem(`exam_${exam.id}_${studentId}`).catch(() => {});
        if (startStorageKey) safeLocalStorageRemove(startStorageKey);
        exitFullscreenSafe();
        toast('Lembar jawaban berhasil dikumpulkan', 'success');
        onComplete();
      } else {
        isSubmittingRef.current = false;
        toast('Gagal mengumpulkan: ' + res.message, 'error');
        setSubmitting(false);
      }
    } catch (err: any) {
      isSubmittingRef.current = false;
      toast('Gagal mengumpulkan: ' + (err?.message || 'Koneksi bermasalah, silakan coba lagi.'), 'error');
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 app-screen z-50 bg-slate-50 flex flex-col lg:flex-row gap-2 lg:gap-4 p-2 lg:p-4 overflow-hidden select-none">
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
              data-testid="exam-countdown"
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
            data-testid="exam-submit-button"
            onClick={handleSubmit}
            disabled={submitting}
            className={`w-full font-medium py-2 sm:py-3 rounded-xl flex justify-center items-center gap-2 btn-touch text-sm sm:text-base transition-colors ${
              timerState.canSubmit
                ? 'bg-violet-600 text-white hover:bg-violet-700'
                : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200/80'
            }`}
          >
            {submitting ? (
              'Memproses...'
            ) : !timerState.canSubmit ? (
              <span data-testid="min-submit-countdown" className="flex items-center gap-2 font-semibold">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                Boleh Kumpul dalam <span className="font-mono text-amber-700">{formatTime(timerState.minSubmitRemainingSec)}</span>
              </span>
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
                  className="w-full h-24 sm:h-28 bg-slate-50 border border-slate-200 mt-3 sm:mt-4 p-2.5 sm:p-3 rounded-xl font-medium text-base sm:text-sm text-slate-700 outline-none focus:border-violet-500 focus:bg-white resize-none custom-scrollbar smooth-transition select-text"
                  placeholder="Ketik jawaban essay di sini..."
                  value={answers[q.id] || ''}
                  onTouchStart={() => {
                    isEssayFocusedRef.current = true;
                    lastEssayInteractionAtRef.current = Date.now();
                  }}
                  onPointerDown={() => {
                    isEssayFocusedRef.current = true;
                    lastEssayInteractionAtRef.current = Date.now();
                  }}
                  onFocus={() => {
                    isEssayFocusedRef.current = true;
                    lastEssayInteractionAtRef.current = Date.now();
                  }}
                  onBlur={() => {
                    isEssayFocusedRef.current = false;
                    lastEssayInteractionAtRef.current = Date.now();
                  }}
                  onChange={e => {
                    isEssayFocusedRef.current = true;
                    lastEssayInteractionAtRef.current = Date.now();
                    handleAnswer(q.id, e.target.value);
                  }}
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
