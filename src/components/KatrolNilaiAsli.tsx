import React, { useState, useEffect, useMemo } from 'react';
import { collection, query, where, updateDoc, doc, onSnapshot, limit } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Scale, AlertCircle, Save, CheckCircle, Sparkles, ArrowRight, Info, Check } from 'lucide-react';
import { useApp } from '../lib/context';
import { api } from '../lib/api';
import { toast } from './ui/Toast';
import { findStudentByAnyId, normalizeId } from '../lib/examMonitoring';
import {
  InlineNilaiDraft,
  KatrolPreviewItem,
  buildKatrolNilaiUpdate,
  buildRawNilaiProsesUpdate,
  calculateKatrolSempurnaKelas,
  filterNilaiByClass,
  mergeInlineNilaiRows
} from '../lib/katrolNilai';
import { getExamTargetClasses } from '../lib/examClasses';
import { isKatrolFeatureEnabled } from '../lib/tokenSettings';

export default function KatrolNilaiAsli() {
  const { user, settings } = useApp();
  const [ujianList, setUjianList] = useState<any[]>([]);
  const [siswaList, setSiswaList] = useState<any[]>([]);
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [selectedUjian, setSelectedUjian] = useState('');
  const [selectedKelas, setSelectedKelas] = useState('');
  const [nilaiList, setNilaiList] = useState<any[]>([]);
  const [inlineValues, setInlineValues] = useState<Record<string, InlineNilaiDraft>>({});
  const [loading, setLoading] = useState(false);
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState('');

  // State for Katrol Nilai Akhir (Rumus Katrol Nilai Sempurna dalam satu kelas)
  const [targetMinInput, setTargetMinInput] = useState<string>('75');
  const [targetMaxInput, setTargetMaxInput] = useState<string>('95');

  const isTeacherRole = user?.role === 'Pengawas' || user?.role === 'Guru';
  const fiturKatrolEnabled = isKatrolFeatureEnabled(settings);
  const allowEditUjian = settings?.tampilkan_jawaban_benar === true;

  const teacherAllowedMapel = useMemo(() => {
    if (isTeacherRole && user?.mengajar && Array.isArray(user.mengajar)) {
      const list = user.mengajar.map((m: any) => normalizeId(m.id_mapel));
      return list.includes('ALL') ? null : list;
    }
    return null;
  }, [isTeacherRole, user]);

  const teacherAllowedKelas = useMemo(() => {
    if (isTeacherRole && user?.mengajar && Array.isArray(user.mengajar)) {
      const list = user.mengajar.map((m: any) => normalizeId(m.id_kelas));
      return list.includes('ALL') ? null : list;
    }
    return null;
  }, [isTeacherRole, user]);

  useEffect(() => {
    let active = true;
    Promise.all([api.call('get_ujian'), api.call('get_siswa'), api.call('get_kelas')])
      .then(([ujianRes, siswaRes, kelasRes]) => {
        if (!active) return;
        let exams = ujianRes.data || [];
        if (teacherAllowedMapel) {
          exams = exams.filter((ex: any) => teacherAllowedMapel.includes(normalizeId(ex.id_mapel)));
        }
        setUjianList(exams);
        setSiswaList(siswaRes.data || []);

        let classes = kelasRes.data || [];
        if (teacherAllowedKelas) {
          classes = classes.filter((k: any) => teacherAllowedKelas.includes(normalizeId(k.id)));
        }
        setKelasList(classes);
      })
      .catch((err) => {
        console.warn('Gagal memuat data proses nilai:', err);
      });

    return () => {
      active = false;
    };
  }, [teacherAllowedMapel, teacherAllowedKelas]);

  useEffect(() => {
    setInlineValues({});
    setSuccessMsg('');
    if (!selectedUjian) {
      setNilaiList([]);
      return;
    }
    const nQ = query(collection(db, 'nilai'), where('id_ujian', '==', selectedUjian), limit(1500));
    const unsubN = onSnapshot(
      nQ,
      (snap) => {
        setNilaiList(snap.docs.map((d) => ({ ...d.data(), id: d.id })));
      },
      (err) => {
        console.warn('Snapshot error (proses nilai):', err);
        toast('Gagal memuat data nilai secara real-time', 'error');
      }
    );
    return () => unsubN();
  }, [selectedUjian]);

  const activeUjian = useMemo(
    () => ujianList.find((u) => normalizeId(u.id) === normalizeId(selectedUjian)),
    [ujianList, selectedUjian]
  );

  // Sync default Target Min with exam KKTP if available when exam changes
  useEffect(() => {
    if (activeUjian && activeUjian.nilai_kkm !== undefined && activeUjian.nilai_kkm !== null && activeUjian.nilai_kkm !== '') {
      const kkm = Number(activeUjian.nilai_kkm);
      if (Number.isFinite(kkm) && kkm > 0 && kkm <= 100) {
        setTargetMinInput(String(kkm));
        if (Number(targetMaxInput) < kkm) {
          setTargetMaxInput(String(Math.min(100, Math.max(95, kkm))));
        }
      }
    }
  }, [activeUjian?.id]);

  // Scoped nilaiList respecting Pengawas allowed classes
  const scopedNilaiList = useMemo(() => {
    if (!teacherAllowedKelas) return nilaiList;
    return nilaiList.filter((n) => {
      const s = findStudentByAnyId(siswaList, n.id_siswa);
      return s ? teacherAllowedKelas.includes(normalizeId(s.id_kelas)) : false;
    });
  }, [nilaiList, siswaList, teacherAllowedKelas]);

  // Available classes for this exam
  const availableClasses = useMemo(() => {
    if (!activeUjian?.id_kelas) return kelasList;
    return getExamTargetClasses(activeUjian.id_kelas, kelasList);
  }, [kelasList, activeUjian]);

  // Auto-select a class when entering Proses Nilai or changing exam
  useEffect(() => {
    if (availableClasses.length === 0) {
      setSelectedKelas('');
      return;
    }
    const stillValid = availableClasses.some((k) => normalizeId(k.id) === normalizeId(selectedKelas));
    if (!stillValid) {
      const classWithScores = availableClasses.find(
        (k) => filterNilaiByClass({ nilaiList: scopedNilaiList, siswaList, kelasId: k.id }).length > 0
      );
      setSelectedKelas(classWithScores ? classWithScores.id : availableClasses[0].id);
    }
  }, [availableClasses, selectedKelas, scopedNilaiList, siswaList]);

  // Scores strictly for the single selected class
  const classNilaiList = useMemo(() => {
    const filtered = filterNilaiByClass({
      nilaiList: scopedNilaiList,
      siswaList,
      kelasId: selectedKelas
    });
    return [...filtered].sort((a, b) => {
      const nameA = String(findStudentByAnyId(siswaList, a.id_siswa)?.nama || a.id_siswa || '');
      const nameB = String(findStudentByAnyId(siswaList, b.id_siswa)?.nama || b.id_siswa || '');
      return nameA.localeCompare(nameB, 'id');
    });
  }, [scopedNilaiList, siswaList, selectedKelas]);

  // Overlay unsaved inline inputs for live preview
  const mergedClassNilaiList = useMemo(
    () => mergeInlineNilaiRows(classNilaiList, inlineValues),
    [classNilaiList, inlineValues]
  );

  const parsedTargetMin = targetMinInput.trim() === '' ? NaN : Number(targetMinInput);
  const parsedTargetMax = targetMaxInput.trim() === '' ? NaN : Number(targetMaxInput);

  const katrolAkhirResult = useMemo(
    () =>
      calculateKatrolSempurnaKelas({
        rows: mergedClassNilaiList,
        targetMin: parsedTargetMin,
        targetMax: parsedTargetMax
      }),
    [mergedClassNilaiList, parsedTargetMin, parsedTargetMax]
  );

  const updateInlineField = (rowId: string, field: keyof InlineNilaiDraft, value: string) => {
    setInlineValues((prev) => ({
      ...prev,
      [rowId]: {
        ...(prev[rowId] || {}),
        [field]: value
      }
    }));
  };

  const clearInlineRows = (rowIds: string[]) => {
    if (rowIds.length === 0) return;
    setInlineValues((prev) => {
      const next = { ...prev };
      for (const id of rowIds) {
        delete next[id];
      }
      return next;
    });
  };

  const getBenarBadgeInfo = (row: any) => {
    const totalPG = activeUjian ? Number(activeUjian.jml_soal) || 0 : 0;
    let displayBenar = row.benar_pg;
    if (displayBenar === undefined || displayBenar === null) {
      if (row.nilai_pg !== undefined && totalPG > 0) {
        displayBenar = Math.round((Number(row.nilai_pg) / 100) * totalPG);
      } else {
        displayBenar = 0;
      }
    }
    return { displayBenar, totalPG };
  };

  const selectedKelasNama =
    kelasList.find((k) => normalizeId(k.id) === normalizeId(selectedKelas))?.nama || selectedKelas;

  const getEffectiveManualNilaiAkhir = (item: KatrolPreviewItem) => {
    if (fiturKatrolEnabled) return undefined;
    const draft = inlineValues[item.row.id];
    if (draft?.nilai_katrol !== undefined) return draft.nilai_katrol;
    const hasComponentEdit =
      draft?.nilai_harian !== undefined ||
      draft?.nilai_tugas !== undefined ||
      draft?.nilai_asli !== undefined;
    if (hasComponentEdit) return undefined;
    return item.row.nilai_katrol;
  };

  const handleSaveSingleRow = async (item: KatrolPreviewItem) => {
    const payload = buildRawNilaiProsesUpdate(item.row, {
      allowEditUjian,
      coerceBlankToZero: true,
      manualNilaiAkhir: getEffectiveManualNilaiAkhir(item)
    });
    if (!payload) return;

    setSavingRowId(item.row.id);
    try {
      await updateDoc(doc(db, 'nilai', item.row.id), { ...payload });
      api.invalidateCache('nilai');
      clearInlineRows([item.row.id]);

      const studentName = findStudentByAnyId(siswaList, item.row.id_siswa)?.nama || item.row.id_siswa;
      if (user) {
        api
          .call('add_activity_log', {
            id_user: user.id || user.username,
            nama_user: user.nama || user.username,
            role: user.role,
            aktivitas: `Menyimpan nilai proses (Harian: ${payload.nilai_harian ?? '-'}, Tugas: ${payload.nilai_tugas ?? '-'}, Akhir: ${payload.nilai_katrol}) untuk ${studentName} pada ujian "${activeUjian?.judul || selectedUjian}"`
          })
          .catch(() => {});
      }

      toast(`Nilai ${studentName} berhasil disimpan ke Nilai Akhir`, 'success');
    } catch (err) {
      console.error(err);
      toast('Gagal menyimpan nilai siswa.', 'error');
    } finally {
      setSavingRowId(null);
    }
  };

  const handleSaveAllRaw = async () => {
    if (!selectedKelas) {
      toast('Silakan pilih kelas terlebih dahulu.', 'warning');
      return;
    }

    const targets = katrolAkhirResult.items
      .map((item) => {
        const isEdited = Boolean(inlineValues[item.row.id]);
        if (!fiturKatrolEnabled && !isEdited && item.nilaiTersimpan !== null) return null;
        if (!item.hasHarianAndTugas && !isEdited) return null;
        const payload = buildRawNilaiProsesUpdate(item.row, {
          allowEditUjian,
          coerceBlankToZero: isEdited,
          manualNilaiAkhir: getEffectiveManualNilaiAkhir(item)
        });
        return payload ? { id: item.row.id, payload } : null;
      })
      .filter((entry): entry is { id: string; payload: NonNullable<ReturnType<typeof buildRawNilaiProsesUpdate>> } => entry !== null);

    if (targets.length === 0) {
      toast('Silakan isi Nilai Harian, Tugas, atau Nilai Akhir Manual minimal untuk satu siswa.', 'warning');
      return;
    }

    setLoading(true);
    setSuccessMsg('');
    try {
      await Promise.all(targets.map((t) => updateDoc(doc(db, 'nilai', t.id), { ...t.payload })));
      api.invalidateCache('nilai');
      clearInlineRows(targets.map((t) => t.id));

      if (user) {
        api
          .call('add_activity_log', {
            id_user: user.id || user.username,
            nama_user: user.nama || user.username,
            role: user.role,
            aktivitas: `Menyimpan nilai proses (tanpa katrol) Kelas ${selectedKelasNama} pada ujian "${activeUjian?.judul || selectedUjian}" untuk ${targets.length} siswa`
          })
          .catch(() => {});
      }

      const skipped = katrolAkhirResult.items.length - targets.length;
      const msg = `Berhasil menyimpan Nilai Harian, Tugas, dan Nilai Akhir (40/20/40) Kelas ${selectedKelasNama} untuk ${targets.length} siswa.${
        skipped > 0 ? ` ${skipped} siswa yang belum diisi Harian/Tugas dilewati.` : ''
      }`;
      setSuccessMsg(msg);
      toast(`Nilai Kelas ${selectedKelasNama} berhasil disimpan!`, 'success');
      setTimeout(() => setSuccessMsg(''), 6000);
    } catch (err) {
      console.error(err);
      toast('Gagal menyimpan nilai kelas.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyKatrolNilaiAkhir = async () => {
    if (!selectedKelas) {
      toast('Silakan pilih kelas terlebih dahulu.', 'warning');
      return;
    }
    if (!katrolAkhirResult.isValidRange) {
      toast(katrolAkhirResult.validationError || 'Rentang nilai tidak valid.', 'error');
      return;
    }
    const eligibleTargets = katrolAkhirResult.items
      .map((item) => {
        const payload = buildKatrolNilaiUpdate(item, { allowEditUjian });
        return payload ? { id: item.row.id, payload } : null;
      })
      .filter((entry): entry is { id: string; payload: NonNullable<ReturnType<typeof buildKatrolNilaiUpdate>> } => entry !== null);

    if (eligibleTargets.length === 0) {
      toast('Belum ada siswa di kelas ini yang sudah diisi Nilai Harian dan Nilai Tugas.', 'warning');
      return;
    }

    setLoading(true);
    setSuccessMsg('');
    try {
      await Promise.all(
        eligibleTargets.map((target) => updateDoc(doc(db, 'nilai', target.id), target.payload))
      );
      api.invalidateCache('nilai');
      clearInlineRows(eligibleTargets.map((t) => t.id));

      if (user) {
        api
          .call('add_activity_log', {
            id_user: user.id || user.username,
            nama_user: user.nama || user.username,
            role: user.role,
            aktivitas: `Katrol Nilai Akhir Sempurna Kelas ${selectedKelasNama} (${parsedTargetMin}–${parsedTargetMax}) pada ujian "${activeUjian?.judul || selectedUjian}" untuk ${eligibleTargets.length} siswa`
          })
          .catch(() => {});
      }

      const msg = `Berhasil menyimpan & mengkatrol Nilai Akhir Kelas ${selectedKelasNama} (rentang ${parsedTargetMin}–${parsedTargetMax}) untuk ${eligibleTargets.length} siswa.${
        katrolAkhirResult.skippedCount > 0
          ? ` ${katrolAkhirResult.skippedCount} siswa dilewati karena belum diisi Nilai Harian/Tugas.`
          : ''
      }`;
      setSuccessMsg(msg);
      toast(`Proses & Katrol Nilai Akhir Kelas ${selectedKelasNama} berhasil diterapkan!`, 'success');
      setTimeout(() => setSuccessMsg(''), 6000);
    } catch (err) {
      console.error(err);
      toast('Gagal menerapkan katrol nilai akhir.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const dirtyCount = classNilaiList.filter((row) => Boolean(inlineValues[row.id])).length;
  const saveableCount = katrolAkhirResult.items.filter((item) => {
    const isEdited = Boolean(inlineValues[item.row.id]);
    if (!fiturKatrolEnabled) {
      return isEdited || (item.hasHarianAndTugas && item.nilaiTersimpan === null);
    }
    return item.hasHarianAndTugas || isEdited;
  }).length;

  return (
    <div className="bg-white rounded-3xl shadow-xl shadow-slate-200/40 border border-slate-100 overflow-hidden w-full max-w-6xl min-w-0">
      <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-4 sm:px-8 py-5 sm:py-6 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-black flex items-center gap-2.5 sm:gap-3">
            <Scale className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
            <span>Proses Nilai</span>
          </h2>
          <p className="text-emerald-100 font-medium text-xs sm:text-sm mt-1">
            Input nilai harian, tugas &amp; proses nilai akhir per kelas
          </p>
        </div>

        <div className="flex bg-white/10 p-1.5 rounded-xl border border-white/20 w-full md:w-auto">
          <select
            aria-label="Pilih Ujian"
            value={selectedUjian}
            onChange={(e) => setSelectedUjian(e.target.value)}
            className="bg-transparent text-white text-sm font-bold outline-none px-3.5 py-2 cursor-pointer w-full md:w-auto"
          >
            <option value="" className="text-slate-800">
              -- Pilih Ujian --
            </option>
            {ujianList.map((ex: any) => (
              <option key={ex.id} value={ex.id} className="text-slate-800">
                {ex.judul}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="p-4 sm:p-6 md:p-8 bg-slate-50/50 min-h-[420px] sm:min-h-[500px]">
        {!selectedUjian ? (
          <div className="text-center py-14 sm:py-20 px-4 bg-white rounded-2xl border border-slate-200">
            <Scale className="w-14 h-14 sm:w-16 sm:h-16 text-slate-300 mx-auto mb-3 sm:mb-4" />
            <p className="text-slate-500 font-bold text-sm sm:text-base">
              Silakan pilih ujian di atas untuk mengisi nilai harian, tugas &amp; memproses nilai akhir.
            </p>
          </div>
        ) : scopedNilaiList.length === 0 ? (
          <div className="text-center py-14 sm:py-20 px-4 bg-white rounded-2xl border border-slate-200">
            <AlertCircle className="w-14 h-14 sm:w-16 sm:h-16 text-slate-300 mx-auto mb-3" />
            <p className="text-slate-500 font-bold text-sm sm:text-base">Belum ada nilai ujian untuk ujian ini.</p>
          </div>
        ) : (
          <div className="space-y-5 sm:space-y-6">
            <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div>
                  <h3 className="font-bold text-slate-900 text-lg flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-emerald-600" />
                    {fiturKatrolEnabled
                      ? 'Input Nilai Harian, Tugas & Katrol Nilai Akhir (Per Kelas)'
                      : 'Input Nilai Harian, Tugas & Proses Nilai Akhir (Per Kelas)'}
                  </h3>
                  <p className="text-slate-500 text-sm mt-1">
                    Isi <strong>Nilai Harian (40%)</strong> dan <strong>Nilai Tugas (20%)</strong> pada tabel di bawah. Nilai Akhir Awal dihitung otomatis dari{' '}
                    <strong>40% Harian + 20% Tugas + 40% Ujian</strong>, lalu hasilnya langsung tampil di menu <strong>Nilai Akhir</strong>.
                  </p>
                </div>

                {/* Class Selector */}
                {availableClasses.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
                      Pilih Kelas:
                    </span>
                    {availableClasses.map((k) => {
                      const isActive = normalizeId(k.id) === normalizeId(selectedKelas);
                      const countInClass = filterNilaiByClass({
                        nilaiList: scopedNilaiList,
                        siswaList,
                        kelasId: k.id
                      }).length;
                      return (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => setSelectedKelas(k.id)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer border ${
                            isActive
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Kelas {k.nama || k.id} ({countInClass})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Action Controls */}
              {fiturKatrolEnabled ? (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end pt-3 border-t border-slate-100">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Nilai Terendah Katrol (Ymin)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        data-testid="input-katrol-min"
                        value={targetMinInput}
                        onChange={(e) => setTargetMinInput(e.target.value)}
                        placeholder="Contoh: 75"
                        className="w-full bg-slate-50 border border-slate-200 text-slate-900 h-11 px-4 rounded-xl outline-none text-sm font-bold font-mono focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Nilai Terbesar Katrol (Ymax)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        data-testid="input-katrol-max"
                        value={targetMaxInput}
                        onChange={(e) => setTargetMaxInput(e.target.value)}
                        placeholder="Contoh: 95"
                        className="w-full bg-slate-50 border border-slate-200 text-slate-900 h-11 px-4 rounded-xl outline-none text-sm font-bold font-mono focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>

                    <button
                      type="button"
                      data-testid="btn-save-raw-nilai"
                      onClick={handleSaveAllRaw}
                      disabled={loading || saveableCount === 0}
                      className="bg-violet-600 hover:bg-violet-700 text-white h-11 px-4 rounded-xl flex items-center justify-center shadow-sm font-bold text-xs sm:text-sm gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{loading ? 'Menyimpan...' : 'Simpan Tanpa Katrol'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="btn-apply-katrol-akhir"
                      onClick={handleApplyKatrolNilaiAkhir}
                      disabled={loading || !katrolAkhirResult.isValidRange || katrolAkhirResult.eligibleCount === 0}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white h-11 px-4 rounded-xl flex items-center justify-center shadow-sm font-bold text-xs sm:text-sm gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Save className="w-4 h-4 shrink-0" />
                      <span>
                        {loading ? 'Menyimpan...' : `Terapkan Katrol Kelas ${selectedKelasNama || ''}`}
                      </span>
                    </button>
                  </div>

                  {katrolAkhirResult.validationError && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      {katrolAkhirResult.validationError}
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                  <p className="text-xs text-slate-500 font-medium">
                    Klik <strong>Simpan</strong> di tiap baris atau <strong>Simpan Semua Nilai</strong> untuk menghitung &amp; mengirim Nilai Akhir ke menu Nilai Akhir.
                  </p>
                  <button
                    type="button"
                    data-testid="btn-save-raw-nilai"
                    onClick={handleSaveAllRaw}
                    disabled={loading || saveableCount === 0}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white h-11 px-5 rounded-xl flex items-center justify-center shadow-sm font-bold text-sm gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Save className="w-4 h-4 shrink-0" />
                    <span>{loading ? 'Menyimpan...' : `Simpan Semua Nilai Kelas ${selectedKelasNama || ''}`}</span>
                  </button>
                </div>
              )}

              {/* Class Range Stats & Formula Info */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Rentang Awal Kelas {selectedKelasNama}</span>
                  <span className="text-sm font-bold font-mono text-slate-800 flex items-center gap-1.5">
                    {katrolAkhirResult.minAwal !== null ? katrolAkhirResult.minAwal : '—'}
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                    {katrolAkhirResult.maxAwal !== null ? katrolAkhirResult.maxAwal : '—'}
                  </span>
                </div>
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-700">Siap Diproses (Ada Harian &amp; Tugas)</span>
                  <span className="text-sm font-bold font-mono text-emerald-700">
                    {katrolAkhirResult.eligibleCount} Siswa
                  </span>
                </div>
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl px-4 py-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-amber-800">Belum Input Harian/Tugas</span>
                  <span className="text-sm font-bold font-mono text-amber-700">
                    {katrolAkhirResult.skippedCount} Siswa
                  </span>
                </div>
              </div>

              {fiturKatrolEnabled && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-2.5 text-xs text-slate-600 flex items-start gap-2">
                  <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Rumus Katrol Nilai Sempurna:</strong>{' '}
                    <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-800">
                      Y = Ymin + ((X - Xmin) / (Xmax - Xmin)) × (Ymax - Ymin)
                    </code>
                    {' '}— Nilai Harian &amp; Tugas yang baru Anda ketik langsung ikut dihitung pada pratinjau dan ikut tersimpan saat menekan <strong>Simpan</strong> maupun <strong>Terapkan Katrol</strong>.
                  </span>
                </div>
              )}

              {dirtyCount > 0 && (
                <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-2.5 rounded-xl text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
                  <span>Ada {dirtyCount} siswa dengan perubahan nilai yang belum disimpan ke Nilai Akhir.</span>
                  <span className="font-mono">
                    {fiturKatrolEnabled
                      ? 'Klik Simpan per baris, Simpan Tanpa Katrol, atau Terapkan Katrol.'
                      : 'Klik Simpan per baris atau Simpan Semua Nilai.'}
                  </span>
                </div>
              )}
            </div>

            {successMsg && (
              <div className="bg-emerald-50 border-l-4 border-emerald-500 p-4 rounded-r-xl shadow-sm flex items-center gap-3">
                <CheckCircle className="w-5 h-5 text-emerald-500 shrink-0" />
                <p className="text-emerald-800 font-medium text-sm">{successMsg}</p>
              </div>
            )}

            {/* Table & Mobile Card View */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              {/* Mobile Card List (< 768px) */}
              <div className="md:hidden p-3 space-y-3 bg-slate-50/50">
                {katrolAkhirResult.items.length === 0 ? (
                  <div className="py-10 px-4 text-center text-slate-500 text-sm font-medium bg-white rounded-xl border border-slate-200">
                    Belum ada data nilai siswa di Kelas {selectedKelasNama || '-'} untuk ujian ini.
                  </div>
                ) : (
                  katrolAkhirResult.items.map((item) => {
                    const sInfo = findStudentByAnyId(siswaList, item.row.id_siswa) || {
                      nama: item.row.id_siswa
                    };
                    const isDirty = Boolean(inlineValues[item.row.id]);
                    const isSavingRow = savingRowId === item.row.id;
                    const { displayBenar, totalPG } = getBenarBadgeInfo(item.row);

                    return (
                      <div key={item.row.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="font-bold text-sm text-slate-900 leading-snug">{sInfo.nama}</h4>
                            {isDirty && (
                              <span className="inline-block mt-1 text-[10px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                                Belum Disimpan
                              </span>
                            )}
                          </div>
                          {fiturKatrolEnabled ? (
                            item.hasHarianAndTugas && item.nilaiHasilKatrol !== null ? (
                              <span className="bg-emerald-100 text-emerald-800 font-bold font-mono text-xs px-2.5 py-1 rounded-lg shrink-0">
                                Katrol: {item.nilaiHasilKatrol}
                                {item.selisih !== null && item.selisih !== 0 ? ` (${item.selisih > 0 ? `+${item.selisih}` : item.selisih})` : ''}
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 px-2 py-1 rounded-lg shrink-0">
                                Isi Harian/Tugas
                              </span>
                            )
                          ) : item.nilaiAkhirAwal !== null ? (
                            <span className="bg-emerald-100 text-emerald-800 font-bold font-mono text-xs px-2.5 py-1 rounded-lg shrink-0">
                              Akhir: {Math.round(item.nilaiAkhirAwal)}
                            </span>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                              Nilai Harian (40%)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              placeholder="0"
                              value={inlineValues[item.row.id]?.nilai_harian ?? item.row.nilai_harian ?? ''}
                              onChange={(e) => updateInlineField(item.row.id, 'nilai_harian', e.target.value)}
                              className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold font-mono text-slate-800 outline-none focus:bg-white focus:border-emerald-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                              Nilai Tugas (20%)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              placeholder="0"
                              value={inlineValues[item.row.id]?.nilai_tugas ?? item.row.nilai_tugas ?? ''}
                              onChange={(e) => updateInlineField(item.row.id, 'nilai_tugas', e.target.value)}
                              className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold font-mono text-slate-800 outline-none focus:bg-white focus:border-emerald-500"
                            />
                          </div>
                        </div>

                        <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold text-slate-400 uppercase">Ujian (40%):</span>
                            {allowEditUjian ? (
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-bold px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded border border-emerald-200 font-mono">
                                  {displayBenar}/{totalPG || '—'} BNR
                                </span>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  placeholder="0"
                                  value={inlineValues[item.row.id]?.nilai_asli ?? item.row.nilai_asli ?? ''}
                                  onChange={(e) => updateInlineField(item.row.id, 'nilai_asli', e.target.value)}
                                  className="w-20 h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-bold font-mono text-slate-800 outline-none focus:border-emerald-500"
                                />
                              </div>
                            ) : (
                              <strong className="text-xs font-bold font-mono text-slate-800">{item.nilaiUjian}</strong>
                            )}
                          </div>
                          <span className="text-xs text-slate-500">
                            {fiturKatrolEnabled ? 'Akhir Awal:' : 'Hitung 40/20/40:'}{' '}
                            <strong className="font-mono text-slate-800">{item.nilaiAkhirAwal ?? '—'}</strong>
                          </span>
                        </div>

                        {!fiturKatrolEnabled && (
                          <div>
                            <label className="block text-[10px] font-bold text-emerald-700 uppercase mb-1">
                              Nilai Akhir Manual (Input Guru)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              placeholder={item.nilaiAkhirAwal !== null ? String(Math.round(item.nilaiAkhirAwal)) : '0'}
                              value={inlineValues[item.row.id]?.nilai_katrol ?? item.row.nilai_katrol ?? ''}
                              onChange={(e) => updateInlineField(item.row.id, 'nilai_katrol', e.target.value)}
                              className="w-full h-10 px-3 bg-emerald-50/50 border border-emerald-200 rounded-xl text-sm font-bold font-mono text-slate-800 outline-none focus:bg-white focus:border-emerald-500"
                            />
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                          <span className="text-xs text-slate-500">
                            Tersimpan:{' '}
                            <strong className="font-mono text-violet-700">
                              {item.nilaiTersimpan !== null ? item.nilaiTersimpan : 'Belum'}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSaveSingleRow(item)}
                            disabled={loading || isSavingRow}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                              isDirty
                                ? 'bg-violet-600 text-white hover:bg-violet-700 shadow-xs'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{isSavingRow ? 'Menyimpan...' : 'Simpan'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop Table (>= 768px) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-700">
                  <thead className="bg-slate-50 text-slate-800 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold min-w-[170px]">Nama Siswa</th>
                      <th className="px-2.5 py-3 font-semibold text-center whitespace-nowrap">
                        <div>Harian</div>
                        <div className="text-[10px] font-medium text-slate-400">40%</div>
                      </th>
                      <th className="px-2.5 py-3 font-semibold text-center whitespace-nowrap">
                        <div>Tugas</div>
                        <div className="text-[10px] font-medium text-slate-400">20%</div>
                      </th>
                      <th className="px-2.5 py-3 font-semibold text-center whitespace-nowrap">
                        <div>Ujian</div>
                        <div className="text-[10px] font-medium text-slate-400">40%</div>
                      </th>
                      <th className="px-2.5 py-3 font-semibold text-center whitespace-nowrap">
                        <div>{fiturKatrolEnabled ? 'Akhir Awal' : 'Hasil 40/20/40'}</div>
                        <div className="text-[10px] font-medium text-slate-400">
                          {fiturKatrolEnabled ? 'Sebelum Katrol' : 'Harian + Tugas + Ujian'}
                        </div>
                      </th>
                      {fiturKatrolEnabled ? (
                        <th className="px-3 py-3 font-semibold text-center whitespace-nowrap">Preview Katrol</th>
                      ) : (
                        <th className="px-2.5 py-3 font-semibold text-center whitespace-nowrap">
                          <div>Nilai Akhir</div>
                          <div className="text-[10px] font-medium text-slate-400">Input Manual Guru</div>
                        </th>
                      )}
                      <th className="px-3 py-3 font-semibold text-center whitespace-nowrap">
                        <div>Tersimpan</div>
                        <div className="text-[10px] font-medium text-slate-400">Nilai Akhir</div>
                      </th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {katrolAkhirResult.items.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-6 py-12 text-center text-slate-500 font-medium">
                          Belum ada data nilai siswa di Kelas {selectedKelasNama || '-'} untuk ujian ini.
                        </td>
                      </tr>
                    ) : (
                      katrolAkhirResult.items.map((item) => {
                        const sInfo = findStudentByAnyId(siswaList, item.row.id_siswa) || {
                          nama: item.row.id_siswa
                        };
                        const isDirty = Boolean(inlineValues[item.row.id]);
                        const isSavingRow = savingRowId === item.row.id;
                        const { displayBenar, totalPG } = getBenarBadgeInfo(item.row);

                        return (
                          <tr
                            key={item.row.id}
                            className={`border-b border-slate-100 last:border-0 ${
                              isDirty ? 'bg-amber-50/40' : 'hover:bg-slate-50/50'
                            }`}
                          >
                            <td className="px-4 py-3 font-medium text-slate-800">
                              <div className="flex flex-col">
                                <span>{sInfo.nama}</span>
                                {isDirty && (
                                  <span className="text-[10px] font-bold text-amber-700">Perubahan belum disimpan</span>
                                )}
                              </div>
                            </td>
                            <td className="px-2.5 py-3 text-center whitespace-nowrap">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                aria-label={`Nilai Harian ${sInfo.nama}`}
                                placeholder="0"
                                value={inlineValues[item.row.id]?.nilai_harian ?? item.row.nilai_harian ?? ''}
                                onChange={(e) => updateInlineField(item.row.id, 'nilai_harian', e.target.value)}
                                className="w-20 px-2.5 py-1.5 text-center font-mono font-semibold text-sm bg-white border border-slate-200 rounded-lg outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                              />
                            </td>
                            <td className="px-2.5 py-3 text-center whitespace-nowrap">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                aria-label={`Nilai Tugas ${sInfo.nama}`}
                                placeholder="0"
                                value={inlineValues[item.row.id]?.nilai_tugas ?? item.row.nilai_tugas ?? ''}
                                onChange={(e) => updateInlineField(item.row.id, 'nilai_tugas', e.target.value)}
                                className="w-20 px-2.5 py-1.5 text-center font-mono font-semibold text-sm bg-white border border-slate-200 rounded-lg outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                              />
                            </td>
                            <td className="px-2.5 py-3 text-center font-mono text-slate-600 whitespace-nowrap">
                              {allowEditUjian ? (
                                <div className="inline-flex flex-col items-center gap-1">
                                  <span className="text-[10px] font-bold px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded border border-emerald-200">
                                    {displayBenar} / {totalPG || '—'} BNR
                                  </span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    aria-label={`Nilai Ujian ${sInfo.nama}`}
                                    placeholder="0"
                                    value={inlineValues[item.row.id]?.nilai_asli ?? item.row.nilai_asli ?? ''}
                                    onChange={(e) => updateInlineField(item.row.id, 'nilai_asli', e.target.value)}
                                    className="w-16 px-2 py-1 text-center font-mono font-bold text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-emerald-500"
                                  />
                                </div>
                              ) : (
                                item.nilaiUjian
                              )}
                            </td>
                            <td className="px-2.5 py-3 text-center font-mono whitespace-nowrap">
                              {item.nilaiAkhirAwal !== null ? (
                                <span className="bg-slate-100 text-slate-800 font-bold px-2.5 py-1 rounded-lg inline-block">
                                  {Math.round(item.nilaiAkhirAwal)}
                                </span>
                              ) : (
                                <span className="text-slate-400 text-xs">—</span>
                              )}
                            </td>
                            {fiturKatrolEnabled ? (
                              <td className="px-3 py-3 text-center whitespace-nowrap">
                                {item.hasHarianAndTugas && item.nilaiHasilKatrol !== null ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <span className="bg-emerald-100 text-emerald-800 font-bold font-mono px-2.5 py-1 rounded-lg">
                                      {item.nilaiHasilKatrol}
                                    </span>
                                    {item.selisih !== null && item.selisih !== 0 && (
                                      <span
                                        className={`text-[11px] font-bold font-mono ${
                                          item.selisih > 0 ? 'text-emerald-600' : 'text-rose-600'
                                        }`}
                                      >
                                        ({item.selisih > 0 ? `+${item.selisih}` : item.selisih})
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span
                                    title="Isi Nilai Harian dan Nilai Tugas pada baris ini untuk melihat pratinjau katrol"
                                    className="text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 px-2 py-1 rounded-lg inline-block"
                                  >
                                    Isi Harian/Tugas
                                  </span>
                                )}
                              </td>
                            ) : (
                              <td className="px-2.5 py-3 text-center whitespace-nowrap">
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  aria-label={`Nilai Akhir Manual ${sInfo.nama}`}
                                  data-testid={`input-nilai-akhir-manual-${item.row.id}`}
                                  placeholder={item.nilaiAkhirAwal !== null ? String(Math.round(item.nilaiAkhirAwal)) : '0'}
                                  value={inlineValues[item.row.id]?.nilai_katrol ?? item.row.nilai_katrol ?? ''}
                                  onChange={(e) => updateInlineField(item.row.id, 'nilai_katrol', e.target.value)}
                                  className="w-20 px-2.5 py-1.5 text-center font-mono font-bold text-sm bg-white border border-emerald-200 rounded-lg outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                                />
                              </td>
                            )}
                            <td className="px-3 py-3 text-center font-mono whitespace-nowrap">
                              {item.nilaiTersimpan !== null ? (
                                <span className="bg-violet-50 text-violet-700 border border-violet-200 font-bold px-2.5 py-1 rounded-lg inline-block">
                                  {item.nilaiTersimpan}
                                </span>
                              ) : (
                                <span className="text-slate-400 text-xs italic">Belum diproses</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleSaveSingleRow(item)}
                                disabled={loading || isSavingRow}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                                  isDirty
                                    ? 'bg-violet-600 text-white hover:bg-violet-700 shadow-xs'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                <Save className="w-3.5 h-3.5" />
                                <span>{isSavingRow ? '...' : 'Simpan'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
