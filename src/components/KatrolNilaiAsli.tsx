import React, { useState, useEffect, useMemo } from 'react';
import { collection, query, where, updateDoc, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Scale, AlertCircle, Save, CheckCircle, Sparkles, ArrowRight, Info } from 'lucide-react';
import { useApp } from '../lib/context';
import { api } from '../lib/api';
import { toast } from './ui/Toast';
import { findStudentByAnyId, normalizeId } from '../lib/examMonitoring';
import { calculateKatrolSempurnaKelas, filterNilaiByClass } from '../lib/katrolNilai';

type KatrolMode = 'massal' | 'individu' | 'katrol_akhir';

export default function KatrolNilaiAsli() {
  const { user } = useApp();
  const [ujianList, setUjianList] = useState<any[]>([]);
  const [siswaList, setSiswaList] = useState<any[]>([]);
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [selectedUjian, setSelectedUjian] = useState('');
  const [selectedKelas, setSelectedKelas] = useState('');
  const [nilaiList, setNilaiList] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [katrolType, setKatrolType] = useState('tambah'); // 'tambah' or 'persen'
  const [katrolValue, setKatrolValue] = useState(10);
  const [successMsg, setSuccessMsg] = useState('');
  const [katrolMode, setKatrolMode] = useState<KatrolMode>('massal');
  const [editingNilai, setEditingNilai] = useState<Record<string, string>>({});

  // State for Katrol Nilai Akhir (Rumus Katrol Nilai Sempurna dalam satu kelas)
  const [targetMinInput, setTargetMinInput] = useState<string>('75');
  const [targetMaxInput, setTargetMaxInput] = useState<string>('95');

  const teacherAllowedMapel = useMemo(() => {
    if (user?.role === 'Pengawas' && user?.mengajar && Array.isArray(user.mengajar)) {
      const list = user.mengajar.map((m: any) => normalizeId(m.id_mapel));
      return list.includes('ALL') ? null : list;
    }
    return null;
  }, [user]);

  const teacherAllowedKelas = useMemo(() => {
    if (user?.role === 'Pengawas' && user?.mengajar && Array.isArray(user.mengajar)) {
      const list = user.mengajar.map((m: any) => normalizeId(m.id_kelas));
      return list.includes('ALL') ? null : list;
    }
    return null;
  }, [user]);

  useEffect(() => {
    const unsubU = onSnapshot(query(collection(db, 'ujian')), (snap) => {
      let exams = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      if (teacherAllowedMapel) {
        exams = exams.filter((ex: any) => teacherAllowedMapel.includes(normalizeId(ex.id_mapel)));
      }
      setUjianList(exams);
    });

    const unsubS = onSnapshot(query(collection(db, 'siswa')), (snap) => {
      setSiswaList(snap.docs.map((d) => ({ ...d.data(), id: d.id })));
    });

    const unsubK = onSnapshot(query(collection(db, 'kelas')), (snap) => {
      let classes = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      if (teacherAllowedKelas) {
        classes = classes.filter((k: any) => teacherAllowedKelas.includes(normalizeId(k.id)));
      }
      setKelasList(classes);
    });

    return () => {
      unsubU();
      unsubS();
      unsubK();
    };
  }, [teacherAllowedMapel, teacherAllowedKelas]);

  useEffect(() => {
    if (!selectedUjian) {
      setNilaiList([]);
      return;
    }
    const nQ = query(collection(db, 'nilai'), where('id_ujian', '==', selectedUjian));
    const unsubN = onSnapshot(nQ, (snap) => {
      setNilaiList(snap.docs.map((d) => ({ ...d.data(), id: d.id })));
    });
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
    const examKelasId = normalizeId(activeUjian?.id_kelas);
    if (examKelasId && examKelasId !== 'ALL') {
      return kelasList.filter((k) => normalizeId(k.id) === examKelasId);
    }
    return kelasList;
  }, [kelasList, activeUjian]);

  // Auto-select a class when entering Katrol Nilai Akhir or changing exam
  useEffect(() => {
    if (availableClasses.length === 0) {
      setSelectedKelas('');
      return;
    }
    const stillValid = availableClasses.some((k) => normalizeId(k.id) === normalizeId(selectedKelas));
    if (!stillValid) {
      // Prefer the first class that already has scores in this exam
      const classWithScores = availableClasses.find(
        (k) => filterNilaiByClass({ nilaiList: scopedNilaiList, siswaList, kelasId: k.id }).length > 0
      );
      setSelectedKelas(classWithScores ? classWithScores.id : availableClasses[0].id);
    }
  }, [availableClasses, selectedKelas, scopedNilaiList, siswaList]);

  // Scores strictly for the single selected class (used by Katrol Nilai Akhir)
  const classNilaiList = useMemo(() => {
    const filtered = filterNilaiByClass({
      nilaiList: scopedNilaiList,
      siswaList,
      kelasId: selectedKelas
    });
    return [...filtered].sort((a, b) => {
      const nameA = findStudentByAnyId(siswaList, a.id_siswa)?.nama || String(a.id_siswa || '');
      const nameB = findStudentByAnyId(siswaList, b.id_siswa)?.nama || String(b.id_siswa || '');
      return nameA.localeCompare(nameB, 'id');
    });
  }, [scopedNilaiList, siswaList, selectedKelas]);

  const parsedTargetMin = targetMinInput.trim() === '' ? NaN : Number(targetMinInput);
  const parsedTargetMax = targetMaxInput.trim() === '' ? NaN : Number(targetMaxInput);

  const katrolAkhirResult = useMemo(
    () =>
      calculateKatrolSempurnaKelas({
        rows: classNilaiList,
        targetMin: parsedTargetMin,
        targetMax: parsedTargetMax
      }),
    [classNilaiList, parsedTargetMin, parsedTargetMax]
  );

  const handleApplyKatrol = async () => {
    if (scopedNilaiList.length === 0) return;
    setLoading(true);
    setSuccessMsg('');
    try {
      const promises = scopedNilaiList.map((n) => {
        let currentAsli = parseInt(n.nilai_asli || 0);
        let newAsli = currentAsli;
        if (katrolType === 'tambah') {
          newAsli += Number(katrolValue);
        } else if (katrolType === 'persen') {
          newAsli += Math.round(currentAsli * (Number(katrolValue) / 100));
        }
        if (newAsli > 100) newAsli = 100;

        const harian = parseFloat(n.nilai_harian ?? '0');
        const tugas = parseFloat(n.nilai_tugas ?? '0');
        const akhir = harian * 0.4 + tugas * 0.2 + newAsli * 0.4;
        const nilai_katrol = Math.round(akhir);

        return updateDoc(doc(db, 'nilai', n.id), {
          nilai_asli: newAsli,
          nilai_katrol
        });
      });

      await Promise.all(promises);
      const msg = `Berhasil mengkatrol nilai asli untuk ${scopedNilaiList.length} peserta.`;
      setSuccessMsg(msg);
      toast(msg, 'success');
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err) {
      console.error(err);
      toast('Gagal memproses katrol nilai.', 'error');
    }
    setLoading(false);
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
    const eligibleItems = katrolAkhirResult.items.filter(
      (item) => item.hasHarianAndTugas && item.nilaiHasilKatrol !== null
    );
    if (eligibleItems.length === 0) {
      toast('Belum ada siswa di kelas ini yang sudah diinput Nilai Harian dan Nilai Tugas.', 'warning');
      return;
    }

    setLoading(true);
    setSuccessMsg('');
    try {
      await Promise.all(
        eligibleItems.map((item) =>
          updateDoc(doc(db, 'nilai', item.row.id), {
            // ONLY update Nilai Akhir (nilai_katrol), NEVER modify nilai_asli (Nilai Ujian)
            nilai_katrol: item.nilaiHasilKatrol,
            nilai_akhir_asli: item.nilaiAkhirAwal
          })
        )
      );

      const kelasNama =
        kelasList.find((k) => normalizeId(k.id) === normalizeId(selectedKelas))?.nama || selectedKelas;

      if (user) {
        api
          .call('add_activity_log', {
            id_user: user.id || user.username,
            nama_user: user.nama || user.username,
            role: user.role,
            aktivitas: `Katrol Nilai Akhir Sempurna Kelas ${kelasNama} (${parsedTargetMin}–${parsedTargetMax}) pada ujian "${activeUjian?.judul || selectedUjian}" untuk ${eligibleItems.length} siswa`
          })
          .catch(() => {});
      }

      const msg = `Berhasil mengkatrol Nilai Akhir Kelas ${kelasNama} (rentang ${parsedTargetMin}–${parsedTargetMax}) untuk ${eligibleItems.length} siswa.${
        katrolAkhirResult.skippedCount > 0
          ? ` ${katrolAkhirResult.skippedCount} siswa dilewati karena belum ada Nilai Harian/Tugas.`
          : ''
      }`;
      setSuccessMsg(msg);
      toast(`Katrol Nilai Akhir Kelas ${kelasNama} berhasil diterapkan!`, 'success');
      setTimeout(() => setSuccessMsg(''), 6000);
    } catch (err) {
      console.error(err);
      toast('Gagal menerapkan katrol nilai akhir.', 'error');
    }
    setLoading(false);
  };

  const handleEditNilai = (id: string, val: string) => {
    setEditingNilai((prev) => ({ ...prev, [id]: val }));
  };

  const saveIndividual = async (n: any) => {
    const valStr = editingNilai[n.id];
    if (valStr === undefined) return;
    let newAsli = parseInt(valStr);
    if (isNaN(newAsli)) return;
    if (newAsli > 100) newAsli = 100;

    setLoading(true);
    try {
      const harian = parseFloat(n.nilai_harian ?? '0');
      const tugas = parseFloat(n.nilai_tugas ?? '0');
      const akhir = harian * 0.4 + tugas * 0.2 + newAsli * 0.4;
      const nilai_katrol = Math.round(akhir);

      await updateDoc(doc(db, 'nilai', n.id), {
        nilai_asli: newAsli,
        nilai_katrol
      });
      setSuccessMsg('Berhasil memperbarui nilai untuk satu peserta.');
      toast('Nilai peserta berhasil diperbarui', 'success');
      setTimeout(() => setSuccessMsg(''), 3000);
      setEditingNilai((prev) => {
        const next = { ...prev };
        delete next[n.id];
        return next;
      });
    } catch (err) {
      toast('Gagal memproses nilai.', 'error');
    }
    setLoading(false);
  };

  const selectedKelasNama =
    kelasList.find((k) => normalizeId(k.id) === normalizeId(selectedKelas))?.nama || selectedKelas;

  return (
    <div className="bg-white rounded-3xl shadow-xl shadow-slate-200/40 border border-slate-100 overflow-hidden w-full max-w-6xl">
      <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-8 py-6 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black flex items-center gap-3">
            <Scale className="w-7 h-7" />
            Penyesuaian Nilai
          </h2>
          <p className="text-emerald-100 font-medium text-sm mt-1">
            Penyesuaian nilai ujian atau katrol nilai akhir sempurna per kelas
          </p>
        </div>

        <div className="flex bg-white/10 p-1.5 rounded-xl border border-white/20">
          <select
            value={selectedUjian}
            onChange={(e) => setSelectedUjian(e.target.value)}
            className="bg-transparent text-white font-bold outline-none px-4 py-2 cursor-pointer w-full md:w-auto appearance-none"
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

      <div className="p-6 md:p-8 bg-slate-50/50 min-h-[500px]">
        {!selectedUjian ? (
          <div className="text-center py-20 bg-white rounded-2xl border border-slate-200">
            <Scale className="w-16 h-16 text-slate-300 mx-auto mb-4" />
            <p className="text-slate-500 font-bold">
              Silahkan pilih ujian di atas untuk menyesuaikan nilai.
            </p>
          </div>
        ) : scopedNilaiList.length === 0 ? (
          <div className="text-center py-20 bg-white rounded-2xl border border-slate-200">
            <AlertCircle className="w-16 h-16 text-slate-300 mx-auto mb-3" />
            <p className="text-slate-500 font-bold">Belum ada nilai untuk ujian ini.</p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Mode Tabs */}
            <div className="flex flex-wrap border-b border-slate-200 mb-6 gap-6">
              <button
                type="button"
                onClick={() => setKatrolMode('massal')}
                className={`pb-3 font-semibold text-sm cursor-pointer transition-colors ${
                  katrolMode === 'massal'
                    ? 'border-b-2 border-emerald-600 text-emerald-600'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Penyesuaian Massal
              </button>
              <button
                type="button"
                onClick={() => setKatrolMode('individu')}
                className={`pb-3 font-semibold text-sm cursor-pointer transition-colors ${
                  katrolMode === 'individu'
                    ? 'border-b-2 border-emerald-600 text-emerald-600'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Penyesuaian Individu
              </button>
              <button
                type="button"
                data-testid="tab-katrol-akhir"
                onClick={() => setKatrolMode('katrol_akhir')}
                className={`pb-3 font-semibold text-sm cursor-pointer transition-colors flex items-center gap-1.5 ${
                  katrolMode === 'katrol_akhir'
                    ? 'border-b-2 border-emerald-600 text-emerald-600'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Sparkles className="w-4 h-4" />
                Katrol Nilai Akhir
              </button>
            </div>

            {katrolMode === 'massal' && (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-center gap-4">
                <div className="flex-1">
                  <h3 className="font-bold text-slate-800 mb-1">Penyesuaian Nilai Ujian Massal</h3>
                  <p className="text-slate-500 text-sm">
                    Tambahkan poin nilai asli ujian ke semua peserta. Tipe: Poin Fix atau Persentase.
                  </p>
                </div>

                <div className="flex gap-2 w-full sm:w-auto">
                  <select
                    value={katrolType}
                    onChange={(e) => setKatrolType(e.target.value)}
                    className="bg-slate-50 border border-slate-200 text-slate-700 h-11 px-4 rounded-xl outline-none text-sm font-semibold focus:border-emerald-500"
                  >
                    <option value="tambah">+ Tambah Poin</option>
                    <option value="persen">+ Persentase (%)</option>
                  </select>

                  <input
                    type="number"
                    value={katrolValue}
                    onChange={(e) => setKatrolValue(Number(e.target.value))}
                    className="bg-slate-50 border border-slate-200 text-slate-700 h-11 w-24 px-4 rounded-xl outline-none text-sm font-semibold focus:border-emerald-500 text-center"
                  />

                  <button
                    type="button"
                    onClick={handleApplyKatrol}
                    disabled={loading}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white h-11 px-6 rounded-xl flex items-center justify-center shrink-0 shadow-sm font-bold gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-4 h-4" /> {loading ? 'Memproses...' : 'Terapkan'}
                  </button>
                </div>
              </div>
            )}

            {katrolMode === 'individu' && (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-800 mb-1">Penyesuaian Individu</h3>
                <p className="text-slate-500 text-sm">
                  Ubah dan simpan nilai asli peserta ujian secara individu dengan memasukkan nilai langsung pada tabel.
                </p>
              </div>
            )}

            {katrolMode === 'katrol_akhir' && (
              <div className="space-y-4">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div>
                      <h3 className="font-bold text-slate-900 text-lg flex items-center gap-2">
                        <Sparkles className="w-5 h-5 text-emerald-600" />
                        Katrol Nilai Akhir Sempurna (Per Kelas)
                      </h3>
                      <p className="text-slate-500 text-sm mt-1">
                        Menyesuaikan <strong>Nilai Akhir</strong> (hasil gabungan 40% Nilai Harian + 20% Nilai Tugas + 40% Nilai Ujian) dalam satu kelas secara proporsional tanpa mengubah Nilai Ujian.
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

                  {/* Inputs: Nilai Terendah & Nilai Terbesar yang diinginkan */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Nilai Terendah Diinginkan (Ymin)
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
                        Nilai Terbesar Diinginkan (Ymax)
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
                      data-testid="btn-apply-katrol-akhir"
                      onClick={handleApplyKatrolNilaiAkhir}
                      disabled={loading || !katrolAkhirResult.isValidRange || katrolAkhirResult.eligibleCount === 0}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white h-11 px-6 rounded-xl flex items-center justify-center shadow-sm font-bold gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      {loading
                        ? 'Menyimpan...'
                        : `Terapkan ke Kelas ${selectedKelasNama || ''}`}
                    </button>
                  </div>

                  {katrolAkhirResult.validationError && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      {katrolAkhirResult.validationError}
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
                      <span className="text-xs font-semibold text-emerald-700">Siap Dikatrol (Ada Harian & Tugas)</span>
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

                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-2.5 text-xs text-slate-600 flex items-start gap-2">
                    <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Rumus Katrol Nilai Sempurna:</strong>{' '}
                      <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-800">
                        Y = Ymin + ((X - Xmin) / (Xmax - Xmin)) × (Ymax - Ymin)
                      </code>
                      {' '}— Siswa dengan Nilai Akhir Awal terendah di kelas menjadi <strong>Ymin</strong>, tertinggi menjadi <strong>Ymax</strong>, dan siswa yang belum diinput Nilai Harian/Tugas di menu <strong>Nilai Akhir</strong> otomatis dilewati.
                    </span>
                  </div>
                </div>
              </div>
            )}

            {successMsg && (
              <div className="bg-emerald-50 border-l-4 border-emerald-500 p-4 rounded-r-xl shadow-sm flex items-center gap-3">
                <CheckCircle className="w-5 h-5 text-emerald-500 shrink-0" />
                <p className="text-emerald-800 font-medium text-sm">{successMsg}</p>
              </div>
            )}

            {/* Table View */}
            {katrolMode === 'katrol_akhir' ? (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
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
                          <div>Akhir Awal</div>
                          <div className="text-[10px] font-medium text-slate-400">Sebelum Katrol</div>
                        </th>
                        <th className="px-3 py-3 font-semibold text-center whitespace-nowrap">Preview Katrol</th>
                        <th className="px-4 py-3 font-semibold text-center whitespace-nowrap">
                          <div>Tersimpan</div>
                          <div className="text-[10px] font-medium text-slate-400">Nilai Akhir</div>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {katrolAkhirResult.items.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-6 py-12 text-center text-slate-500 font-medium">
                            Belum ada data nilai siswa di Kelas {selectedKelasNama || '-'} untuk ujian ini.
                          </td>
                        </tr>
                      ) : (
                        katrolAkhirResult.items.map((item) => {
                          const sInfo = findStudentByAnyId(siswaList, item.row.id_siswa) || {
                            nama: item.row.id_siswa
                          };
                          return (
                            <tr
                              key={item.row.id}
                              className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50"
                            >
                              <td className="px-4 py-3 font-medium text-slate-800">{sInfo.nama}</td>
                              <td className="px-2.5 py-3 text-center font-mono whitespace-nowrap">
                                {item.nilaiHarian !== null ? (
                                  <span className="font-semibold text-slate-700">{item.nilaiHarian}</span>
                                ) : (
                                  <span className="text-slate-400 italic text-xs">Belum</span>
                                )}
                              </td>
                              <td className="px-2.5 py-3 text-center font-mono whitespace-nowrap">
                                {item.nilaiTugas !== null ? (
                                  <span className="font-semibold text-slate-700">{item.nilaiTugas}</span>
                                ) : (
                                  <span className="text-slate-400 italic text-xs">Belum</span>
                                )}
                              </td>
                              <td className="px-2.5 py-3 text-center font-mono text-slate-600 whitespace-nowrap">
                                {item.nilaiUjian}
                              </td>
                              <td className="px-2.5 py-3 text-center font-mono whitespace-nowrap">
                                {item.nilaiAkhirAwal !== null ? (
                                  <span className="bg-slate-100 text-slate-800 font-bold px-2.5 py-1 rounded-lg inline-block">
                                    {item.nilaiAkhirAwal}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-xs">—</span>
                                )}
                              </td>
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
                                    title="Belum input Nilai Harian dan Nilai Tugas di menu Nilai Akhir"
                                    className="text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 px-2 py-1 rounded-lg inline-block"
                                  >
                                    Belum Harian/Tugas
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-center font-mono whitespace-nowrap">
                                {item.nilaiTersimpan !== null && item.nilaiTersimpan > 0 ? (
                                  <span className="bg-violet-50 text-violet-700 border border-violet-200 font-bold px-2.5 py-1 rounded-lg inline-block">
                                    {item.nilaiTersimpan}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-xs italic">Belum diproses</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                <table className="w-full text-left text-sm whitespace-nowrap text-slate-700">
                  <thead className="bg-slate-50 text-slate-800 border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-4 font-semibold">Nama Siswa</th>
                      <th className="px-6 py-4 font-semibold text-center">Nilai Asli</th>
                      <th className="px-6 py-4 font-semibold text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scopedNilaiList.map((n: any) => {
                      const sInfo = findStudentByAnyId(siswaList, n.id_siswa) || { nama: n.id_siswa };
                      return (
                        <tr
                          key={n.id}
                          className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50"
                        >
                          <td className="px-6 py-4 font-medium">{sInfo.nama}</td>
                          <td className="px-6 py-4 text-center">
                            {katrolMode === 'individu' ? (
                              <div className="flex flex-col gap-1 items-center justify-center">
                                <div className="flex items-center justify-center gap-2">
                                  <input
                                    type="number"
                                    value={editingNilai[n.id] !== undefined ? editingNilai[n.id] : n.nilai_asli}
                                    onChange={(e) => handleEditNilai(n.id, e.target.value)}
                                    className="bg-slate-50 border border-slate-200 text-slate-700 h-9 w-20 px-2 rounded-lg outline-none text-sm font-semibold focus:border-emerald-500 text-center"
                                  />
                                  {editingNilai[n.id] !== undefined &&
                                    editingNilai[n.id] !== String(n.nilai_asli) && (
                                      <button
                                        type="button"
                                        onClick={() => saveIndividual(n)}
                                        disabled={loading}
                                        className="bg-emerald-100 hover:bg-emerald-200 text-emerald-700 h-9 px-3 rounded-lg flex items-center justify-center shrink-0 shadow-sm font-bold transition-colors disabled:opacity-50 text-xs gap-1 cursor-pointer"
                                      >
                                        <Save className="w-3 h-3" /> Simpan
                                      </button>
                                    )}
                                </div>
                                {(() => {
                                  if (activeUjian && activeUjian.nilai_kkm !== undefined) {
                                    const kkm = Number(activeUjian.nilai_kkm);
                                    const valSet =
                                      editingNilai[n.id] !== undefined
                                        ? Number(editingNilai[n.id] || 0)
                                        : Number(n.nilai_asli || 0);
                                    const isPass = valSet >= kkm;
                                    return (
                                      <span
                                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                          isPass ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                                        }`}
                                      >
                                        KKTP: {kkm}
                                      </span>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                            ) : (
                              <div className="flex flex-col gap-1 items-center">
                                <span className="bg-emerald-100 text-emerald-800 font-bold px-3 py-1 rounded-lg inline-block">
                                  {n.nilai_asli}
                                </span>
                                {(() => {
                                  if (activeUjian && activeUjian.nilai_kkm !== undefined) {
                                    const kkm = Number(activeUjian.nilai_kkm);
                                    const n_asli = Number(n.nilai_asli || 0);
                                    const isPass = n_asli >= kkm;
                                    return (
                                      <span
                                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                          isPass ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                                        }`}
                                      >
                                        KKTP: {kkm} {isPass ? '(Lulus)' : '(Remedial)'}
                                      </span>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                            )}
                          </td>
                          <td className="px-6 py-4 text-center">
                            <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2 py-1 rounded">
                              {n.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
