import { useState, useEffect, useMemo } from 'react';
import { X, Save, Tag, Layers, Sparkles } from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toast } from './ui/Toast';
import { KelasRecord, UjianRecord } from '../lib/comprehension';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { isExamMultiClass } from '../lib/examClasses';
import { normalizeId } from '../lib/examMonitoring';

interface CPRecord {
  id: string;
  id_mapel?: string;
  id_kelas?: string;
  capaian_pembelajaran?: string;
  deskripsi?: string;
}

interface MateriSoalModalProps {
  isOpen: boolean;
  onClose: () => void;
  ujianList: UjianRecord[];
  kelasList: KelasRecord[];
  cpList: CPRecord[];
  defaultUjianId?: string;
  onSaved?: () => void;
}

export function MateriSoalModal({
  isOpen,
  onClose,
  ujianList,
  kelasList,
  cpList,
  defaultUjianId,
  onSaved
}: MateriSoalModalProps) {
  const { user } = useApp();
  const [selectedUjianId, setSelectedUjianId] = useState<string>('');
  const [selectedKelasId, setSelectedKelasId] = useState<string>('');
  const [materiMap, setMateriMap] = useState<Record<string, string>>({});
  const [rangeStart, setRangeStart] = useState<number>(1);
  const [rangeEnd, setRangeEnd] = useState<number>(5);
  const [rangeMateri, setRangeMateri] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const selectedUjian = useMemo(
    () => ujianList.find(u => normalizeId(u.id) === normalizeId(selectedUjianId)) || null,
    [ujianList, selectedUjianId]
  );

  const totalSoal = Number(selectedUjian?.jml_soal) || 0;

  const isPerKelasKeyMode = useMemo(() => {
    if (!selectedUjian || !isExamMultiClass(selectedUjian.id_kelas)) return false;
    return Boolean(
      selectedUjian.kunci_jawaban_kelas &&
      Object.keys(selectedUjian.kunci_jawaban_kelas).length > 0
    );
  }, [selectedUjian]);

  const cpSuggestions = useMemo(() => {
    if (!selectedUjian) return [];
    const matching = cpList
      .filter(cp => !selectedUjian.id_mapel || normalizeId(cp.id_mapel) === normalizeId(selectedUjian.id_mapel))
      .map(cp => String(cp.capaian_pembelajaran || '').trim())
      .filter(Boolean);
    return Array.from(new Set(matching));
  }, [cpList, selectedUjian]);

  useEffect(() => {
    if (!isOpen) return;
    const matchedDefault = defaultUjianId
      ? ujianList.find(u => normalizeId(u.id) === normalizeId(defaultUjianId))
      : undefined;
    const initialId = matchedDefault?.id || ujianList[0]?.id || '';
    setSelectedUjianId(initialId);
  }, [isOpen, defaultUjianId, ujianList]);

  useEffect(() => {
    if (!selectedUjian) {
      setMateriMap({});
      setSelectedKelasId('');
      return;
    }

    const jml = Number(selectedUjian.jml_soal) || 0;
    setRangeStart(1);
    setRangeEnd(Math.min(5, Math.max(1, jml)));

    if (isPerKelasKeyMode) {
      const eligibleIds = Object.keys(selectedUjian.kunci_jawaban_kelas || {});
      const nextKelas = eligibleIds.includes(selectedKelasId)
        ? selectedKelasId
        : (eligibleIds[0] || kelasList[0]?.id || '');
      setSelectedKelasId(nextKelas);
      const existing =
        (nextKelas && selectedUjian.materi_soal_kelas?.[nextKelas]) ||
        selectedUjian.materi_soal ||
        {};
      setMateriMap({ ...existing });
    } else {
      setSelectedKelasId('');
      setMateriMap({ ...(selectedUjian.materi_soal || {}) });
    }
  }, [selectedUjian, isPerKelasKeyMode]);

  useEffect(() => {
    if (!selectedUjian || !isPerKelasKeyMode || !selectedKelasId) return;
    const existing =
      selectedUjian.materi_soal_kelas?.[selectedKelasId] ||
      selectedUjian.materi_soal ||
      {};
    setMateriMap({ ...existing });
  }, [selectedKelasId]);

  if (!isOpen) return null;

  const handleApplyRange = () => {
    const label = rangeMateri.trim();
    if (!label) {
      toast('Masukkan nama materi terlebih dahulu', 'warning');
      return;
    }
    const start = Math.max(1, Math.min(totalSoal, Number(rangeStart) || 1));
    const end = Math.max(start, Math.min(totalSoal, Number(rangeEnd) || start));
    setMateriMap(prev => {
      const next = { ...prev };
      for (let i = start; i <= end; i++) {
        next[String(i)] = label;
      }
      return next;
    });
    toast(`Materi "${label}" diterapkan ke soal No. ${start}–${end}`, 'success');
  };

  const handleSave = async () => {
    if (!selectedUjian) return;
    setSaving(true);
    try {
      const cleaned: Record<string, string> = {};
      for (let i = 1; i <= totalSoal; i++) {
        const val = (materiMap[String(i)] || '').trim();
        if (val) cleaned[String(i)] = val;
      }

      const ref = doc(db, 'ujian', selectedUjian.id);
      if (isPerKelasKeyMode && selectedKelasId) {
        const nextMateriKelas = {
          ...(selectedUjian.materi_soal_kelas || {}),
          [selectedKelasId]: cleaned
        };
        await updateDoc(ref, { materi_soal_kelas: nextMateriKelas });
      } else {
        await updateDoc(ref, { materi_soal: cleaned });
      }

      if (user) {
        api.call('add_activity_log', {
          id_user: user.id || user.username,
          nama_user: user.nama || user.username,
          role: user.role,
          aktivitas: `Mengatur pemetaan materi per soal untuk ujian ${selectedUjian.judul || selectedUjian.id}`
        }).catch(() => {});
      }

      api.invalidateCache('ujian');
      onSaved?.();
      toast('Pemetaan materi per soal berhasil disimpan', 'success');
      onClose();
    } catch (err: any) {
      toast('Gagal menyimpan materi soal: ' + (err?.message || 'Error'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/55"
      role="dialog"
      aria-modal="true"
      aria-labelledby="materi-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center shrink-0">
              <Tag className="w-5 h-5" />
            </div>
            <div>
              <h3 id="materi-modal-title" className="text-lg font-bold text-slate-900">
                Atur Materi per Butir Soal
              </h3>
              <p className="text-xs text-slate-500">
                Kelompokkan nomor soal ke materi/topik agar persentase pemahaman per materi lebih akurat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal atur materi soal"
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto custom-scrollbar space-y-5 flex-1">
          {/* Exam & optional class selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="modal-select-ujian" className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                Pilih Ujian
              </label>
              <select
                id="modal-select-ujian"
                value={selectedUjianId}
                onChange={e => setSelectedUjianId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-500"
              >
                {ujianList.length === 0 && <option value="">Belum ada ujian</option>}
                {ujianList.map(u => (
                  <option key={u.id} value={u.id}>
                    {u.judul || u.id} ({Number(u.jml_soal) || 0} PG)
                  </option>
                ))}
              </select>
            </div>

            {isPerKelasKeyMode && (
              <div>
                <label htmlFor="modal-select-kelas" className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                  Pilih Kelas (Kunci Khusus Per Kelas)
                </label>
                <select
                  id="modal-select-kelas"
                  value={selectedKelasId}
                  onChange={e => setSelectedKelasId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-500"
                >
                  {Object.keys(selectedUjian?.kunci_jawaban_kelas || {}).map(kId => {
                    const kObj = kelasList.find(k => k.id === kId);
                    return (
                      <option key={kId} value={kId}>
                        {kObj?.nama || kId}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
          </div>

          {selectedUjian && totalSoal > 0 ? (
            <>
              {/* Fast Bulk Range Tool */}
              <div className="bg-violet-50/60 border border-violet-200/70 rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-violet-700 uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5" />
                  Terapkan Cepat Berdasarkan Rentang Nomor Soal
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-2">
                    <label htmlFor="range-start" className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Dari No.
                    </label>
                    <input
                      id="range-start"
                      type="number"
                      min={1}
                      max={totalSoal}
                      value={rangeStart}
                      onChange={e => setRangeStart(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-violet-500 text-center"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="range-end" className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Sampai No.
                    </label>
                    <input
                      id="range-end"
                      type="number"
                      min={1}
                      max={totalSoal}
                      value={rangeEnd}
                      onChange={e => setRangeEnd(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-violet-500 text-center"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label htmlFor="range-materi" className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Nama Materi / Topik
                    </label>
                    <input
                      id="range-materi"
                      type="text"
                      list="cp-materi-suggestions"
                      placeholder="Contoh: Aljabar Linear / Teks Berita"
                      value={rangeMateri}
                      onChange={e => setRangeMateri(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 outline-none focus:border-violet-500"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <button
                      type="button"
                      onClick={handleApplyRange}
                      className="w-full bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold py-2.5 px-4 rounded-xl transition-colors cursor-pointer"
                    >
                      Terapkan Rentang
                    </button>
                  </div>
                </div>

                {cpSuggestions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-semibold text-slate-500 mr-1">Saran dari Tujuan Pembelajaran:</span>
                    {cpSuggestions.slice(0, 8).map(cp => (
                      <button
                        key={cp}
                        type="button"
                        onClick={() => setRangeMateri(cp)}
                        className="text-[11px] bg-white hover:bg-violet-100 text-violet-700 border border-violet-200 px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer truncate max-w-[200px]"
                        title={cp}
                      >
                        {cp}
                      </button>
                    ))}
                  </div>
                )}

                <datalist id="cp-materi-suggestions">
                  {cpSuggestions.map(cp => (
                    <option key={cp} value={cp} />
                  ))}
                </datalist>
              </div>

              {/* Per-question grid */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Daftar Soal ({totalSoal} Pilihan Ganda)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Kosongkan untuk menggunakan judul ujian ({selectedUjian.judul})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {Array.from({ length: totalSoal }, (_, idx) => {
                    const no = idx + 1;
                    const keyStr = String(no);
                    return (
                      <div
                        key={no}
                        className="flex items-center gap-2.5 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 focus-within:border-violet-500 focus-within:bg-white transition-colors"
                      >
                        <span className="text-xs font-bold font-mono text-slate-600 bg-white border border-slate-200 rounded-lg px-2 py-1 w-14 text-center shrink-0">
                          No. {no}
                        </span>
                        <input
                          type="text"
                          list="cp-materi-suggestions"
                          aria-label={`Materi untuk soal nomor ${no}`}
                          placeholder={selectedUjian.judul || 'Nama materi...'}
                          value={materiMap[keyStr] || ''}
                          onChange={e =>
                            setMateriMap(prev => ({ ...prev, [keyStr]: e.target.value }))
                          }
                          className="flex-1 bg-transparent text-xs font-medium text-slate-800 outline-none placeholder:text-slate-400"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="text-center py-12 px-4 bg-slate-50 rounded-2xl border border-slate-200 text-slate-500">
              <Layers className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">
                {ujianList.length === 0
                  ? 'Belum ada ujian untuk mata pelajaran yang Anda ampu.'
                  : 'Ujian ini belum memiliki soal pilihan ganda.'}
              </p>
              {ujianList.length === 0 && (
                <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                  Setelah Admin menambahkan ujian di Bank Ujian, Anda dapat mengelompokkan nomor soal ke masing-masing materi di sini.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-5 py-2.5 rounded-full bg-white border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !selectedUjian || totalSoal === 0}
            className="px-6 py-2.5 rounded-full bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold flex items-center gap-2 shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Menyimpan...' : 'Simpan Materi Soal'}
          </button>
        </div>
      </div>
    </div>
  );
}
