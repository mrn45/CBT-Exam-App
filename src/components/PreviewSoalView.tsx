import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useApp } from '../lib/context';
import {
  PreviewKelas,
  PreviewMapel,
  PreviewUjian,
  buildQuestionPreviewItems,
  filterPreviewExams,
  getTeacherTaughtClasses,
  getTeacherTaughtMapel,
  resolveExamPdfUrl
} from '../lib/soalPreview';
import { parseAnswerOptions } from '../lib/questionTypes';
import {
  BookOpen,
  Check,
  Clock,
  Eye,
  EyeOff,
  FileSearch,
  FileText,
  GraduationCap,
  Layers,
  Maximize2,
  Minimize2,
  Search,
  Tag
} from 'lucide-react';

interface TextSoalDoc {
  id: string;
  id_ujian?: string;
  nomor?: number;
  pertanyaan?: string;
  opsi_a?: string;
  opsi_b?: string;
  opsi_c?: string;
  opsi_d?: string;
  opsi_e?: string;
  jawaban_benar?: string;
}

export function PreviewSoalView() {
  const { user } = useApp();

  const [ujianList, setUjianList] = useState<PreviewUjian[]>([]);
  const [kelasList, setKelasList] = useState<PreviewKelas[]>([]);
  const [mapelList, setMapelList] = useState<PreviewMapel[]>([]);
  const [soalDocs, setSoalDocs] = useState<TextSoalDoc[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Selection
  const [selectedKelasId, setSelectedKelasId] = useState<string>('');
  const [selectedMapelId, setSelectedMapelId] = useState<string>('');
  const [selectedUjianId, setSelectedUjianId] = useState<string>('');
  const [selectedMateri, setSelectedMateri] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showKunci, setShowKunci] = useState<boolean>(true);
  const [expandedPdf, setExpandedPdf] = useState<boolean>(false);
  const [contentMode, setContentMode] = useState<'pdf' | 'teks'>('pdf');

  useEffect(() => {
    let loaded = 0;
    const total = 4;
    const done = () => {
      loaded += 1;
      if (loaded >= total) setLoading(false);
    };

    const unsubs = [
      onSnapshot(
        collection(db, 'ujian'),
        snap => {
          setUjianList(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })));
          done();
        },
        err => {
          console.warn('Snapshot error (ujian):', err);
          done();
        }
      ),
      onSnapshot(
        collection(db, 'kelas'),
        snap => {
          setKelasList(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })));
          done();
        },
        err => {
          console.warn('Snapshot error (kelas):', err);
          done();
        }
      ),
      onSnapshot(
        collection(db, 'mapel'),
        snap => {
          setMapelList(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })));
          done();
        },
        err => {
          console.warn('Snapshot error (mapel):', err);
          done();
        }
      ),
      onSnapshot(
        collection(db, 'soal'),
        snap => {
          setSoalDocs(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })));
          done();
        },
        err => {
          console.warn('Snapshot error (soal):', err);
          done();
        }
      )
    ];

    return () => unsubs.forEach(u => u());
  }, []);

  const isTeacher = user?.role === 'Pengawas' || user?.role === 'Guru';
  const teacherMengajar = isTeacher ? user?.mengajar : undefined;

  const taughtClasses = useMemo(
    () => getTeacherTaughtClasses(kelasList, teacherMengajar),
    [kelasList, teacherMengajar]
  );

  const taughtMapel = useMemo(
    () => getTeacherTaughtMapel(mapelList, teacherMengajar, selectedKelasId || undefined),
    [mapelList, teacherMengajar, selectedKelasId]
  );

  // Auto-select first taught class once loaded
  useEffect(() => {
    if (!selectedKelasId && taughtClasses.length > 0) {
      setSelectedKelasId(taughtClasses[0].id);
    } else if (selectedKelasId && !taughtClasses.some(k => k.id === selectedKelasId)) {
      setSelectedKelasId(taughtClasses[0]?.id || '');
    }
  }, [taughtClasses, selectedKelasId]);

  // Reset mapel filter if it's no longer in taughtMapel for selected class
  useEffect(() => {
    if (selectedMapelId && !taughtMapel.some(m => m.id === selectedMapelId)) {
      setSelectedMapelId('');
    }
  }, [taughtMapel, selectedMapelId]);

  const filteredExams = useMemo(
    () =>
      filterPreviewExams({
        ujianList,
        mengajar: teacherMengajar,
        selectedKelasId,
        selectedMapelId,
        search: searchQuery
      }),
    [ujianList, teacherMengajar, selectedKelasId, selectedMapelId, searchQuery]
  );

  // Keep selectedUjianId synced to filteredExams
  useEffect(() => {
    if (filteredExams.length === 0) {
      if (selectedUjianId) setSelectedUjianId('');
      return;
    }
    if (!selectedUjianId || !filteredExams.some(u => u.id === selectedUjianId)) {
      setSelectedUjianId(filteredExams[0].id);
    }
  }, [filteredExams, selectedUjianId]);

  const activeExam = useMemo(
    () => filteredExams.find(u => u.id === selectedUjianId) || null,
    [filteredExams, selectedUjianId]
  );

  // Reset materi filter when switching exam or class
  useEffect(() => {
    setSelectedMateri('');
  }, [selectedUjianId, selectedKelasId]);

  const kelasNameMap = useMemo(() => {
    const map = new Map<string, string>();
    kelasList.forEach(k => map.set(k.id, k.nama || k.id));
    return map;
  }, [kelasList]);

  const mapelNameMap = useMemo(() => {
    const map = new Map<string, string>();
    mapelList.forEach(m => map.set(m.id, m.nama || m.id));
    return map;
  }, [mapelList]);

  const effectiveKelasId =
    selectedKelasId ||
    (activeExam?.id_kelas && activeExam.id_kelas !== 'ALL' ? activeExam.id_kelas : '');

  const pdfInfo = useMemo(
    () => resolveExamPdfUrl(activeExam, effectiveKelasId || undefined),
    [activeExam, effectiveKelasId]
  );

  const { items: allQuestionItems, materiList } = useMemo(
    () => buildQuestionPreviewItems(activeExam, effectiveKelasId || undefined),
    [activeExam, effectiveKelasId]
  );

  const visibleQuestionItems = useMemo(() => {
    if (!selectedMateri) return allQuestionItems;
    return allQuestionItems.filter(item => item.materi === selectedMateri);
  }, [allQuestionItems, selectedMateri]);

  const examTextSoals = useMemo(() => {
    if (!activeExam) return [];
    return soalDocs
      .filter(s => s.id_ujian === activeExam.id)
      .sort((a, b) => (Number(a.nomor) || 0) - (Number(b.nomor) || 0));
  }, [soalDocs, activeExam]);

  useEffect(() => {
    if (pdfInfo.source === 'none' && examTextSoals.length > 0) {
      setContentMode('teks');
    } else {
      setContentMode('pdf');
    }
  }, [pdfInfo.source, examTextSoals.length, activeExam?.id]);

  const pgKompleksCount = useMemo(
    () => allQuestionItems.filter(i => i.jenisSoal === 'PG_KOMPLEKS').length,
    [allQuestionItems]
  );

  const activeKelasLabel = effectiveKelasId
    ? kelasNameMap.get(effectiveKelasId) || effectiveKelasId
    : 'Semua Kelas';

  if (loading) {
    return (
      <div className="w-full max-w-7xl mx-auto py-20 flex flex-col items-center justify-center text-slate-400">
        <div className="w-9 h-9 border-4 border-violet-500 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-sm font-medium">Memuat pratinjau soal...</p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto space-y-5">
      {/* Header & Teacher Taught Scope */}
      <div className="bg-white border border-slate-200 rounded-[2rem] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-violet-500/10 text-violet-600 border border-violet-500/20 rounded-xl flex items-center justify-center shrink-0">
              <FileSearch className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900 tracking-tight">Preview Soal</h3>
              <p className="text-sm text-slate-500 mt-0.5">
                Pratinjau naskah soal, materi, dan struktur jawaban sesuai mata pelajaran yang Anda ajarkan
              </p>
            </div>
          </div>

          {/* Taught Mapel Summary */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mr-1">
              <BookOpen className="w-3.5 h-3.5 text-violet-600" /> Materi Diampu:
            </span>
            {taughtMapel.length > 0 ? (
              taughtMapel.map(m => (
                <span
                  key={m.id}
                  className="text-xs font-bold bg-violet-50 text-violet-700 border border-violet-200 px-3 py-1 rounded-xl"
                >
                  {m.nama || m.id}
                </span>
              ))
            ) : (
              <span className="text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200 px-3 py-1 rounded-xl">
                Semua Mapel
              </span>
            )}
          </div>
        </div>

        {/* Class Selector + Filters */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3.5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5 mr-1">
                <GraduationCap className="w-4 h-4 text-violet-600" /> Pilih Kelas:
              </span>
              {taughtClasses.length > 0 && taughtClasses.length <= 8 ? (
                <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Pilih Kelas Cepat">
                  {taughtClasses.map(k => {
                    const isSelected = selectedKelasId === k.id;
                    return (
                      <button
                        key={k.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedKelasId(k.id)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-violet-400'
                        }`}
                      >
                        Kelas {k.nama || k.id}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Dropdown Pilih Kelas (always available for accessibility & large class lists) */}
              <select
                aria-label="Pilih Kelas"
                value={selectedKelasId}
                onChange={e => setSelectedKelasId(e.target.value)}
                className="bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-800 outline-none focus:border-violet-500 cursor-pointer"
              >
                {taughtClasses.length === 0 && <option value="">Semua Kelas</option>}
                {taughtClasses.map(k => (
                  <option key={k.id} value={k.id}>
                    Kelas {k.nama || k.id}
                  </option>
                ))}
              </select>

              {/* Mapel Filter (if teacher teaches > 1 subject) */}
              {taughtMapel.length > 1 && (
                <select
                  aria-label="Filter Mata Pelajaran"
                  value={selectedMapelId}
                  onChange={e => setSelectedMapelId(e.target.value)}
                  className="bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-800 outline-none focus:border-violet-500 cursor-pointer"
                >
                  <option value="">Semua Mapel Diampu</option>
                  {taughtMapel.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.nama || m.id}
                    </option>
                  ))}
                </select>
              )}

              {/* Search by exam title / materi */}
              <div className="relative min-w-[190px] flex-1 sm:flex-none">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Cari ujian atau materi..."
                  className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3.5 py-2 text-xs sm:text-sm text-slate-800 outline-none focus:border-violet-500"
                />
              </div>
            </div>
          </div>

          {/* Exam Selector Strip */}
          {filteredExams.length > 0 && (
            <div className="pt-3 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center gap-2.5">
              <label
                htmlFor="preview-exam-select"
                className="text-xs font-bold uppercase tracking-wider text-slate-500 shrink-0"
              >
                Pilih Paket Ujian ({filteredExams.length}):
              </label>
              <select
                id="preview-exam-select"
                value={selectedUjianId}
                onChange={e => setSelectedUjianId(e.target.value)}
                className="flex-1 bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-sm font-bold text-slate-900 outline-none focus:border-violet-500 cursor-pointer"
              >
                {filteredExams.map(u => {
                  const mName = u.id_mapel ? mapelNameMap.get(u.id_mapel) || u.id_mapel : '-';
                  const jml = Number(u.jml_soal) || 0;
                  return (
                    <option key={u.id} value={u.id}>
                      {u.judul || 'Tanpa Judul'} — {mName} ({jml} Soal PG)
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Main Preview Content */}
      {!activeExam ? (
        <div className="bg-white border border-slate-200 rounded-[2rem] py-16 px-6 text-center flex flex-col items-center justify-center">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-4">
            <Layers className="w-8 h-8" />
          </div>
          <h4 className="text-lg font-bold text-slate-800">Belum Ada Soal untuk Pilihan Ini</h4>
          <p className="text-sm text-slate-500 max-w-md mt-1.5">
            Tidak ditemukan paket ujian untuk <strong>Kelas {activeKelasLabel}</strong> pada mata pelajaran yang Anda ajarkan.
          </p>
          {(searchQuery || selectedMapelId) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedMapelId('');
              }}
              className="mt-4 px-5 py-2.5 rounded-full bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold cursor-pointer"
            >
              Reset Pencarian
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Active Exam Metadata Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Mata Pelajaran</p>
              <p className="text-sm font-bold text-slate-900 mt-1 truncate">
                {activeExam.id_mapel ? mapelNameMap.get(activeExam.id_mapel) || activeExam.id_mapel : '-'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Kelas Dipilih</p>
              <p className="text-sm font-bold text-violet-700 mt-1 truncate">Kelas {activeKelasLabel}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Jumlah Soal</p>
              <p className="text-sm font-bold text-slate-900 mt-1">
                {Number(activeExam.jml_soal) || 0} PG
                {pgKompleksCount > 0 ? ` (${pgKompleksCount} Kompleks)` : ''}
                {Number(activeExam.jml_essay) > 0 ? ` + ${activeExam.jml_essay} Essay` : ''}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Durasi & Status</p>
              <p className="text-sm font-bold text-slate-900 mt-1 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>{Number(activeExam.durasi_menit) || Number(activeExam.durasi) || 0} Menit</span>
                <span
                  className={`ml-auto text-[10px] px-2 py-0.5 rounded-full font-bold ${
                    activeExam.status === 'Aktif'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {activeExam.status || 'Draft'}
                </span>
              </p>
            </div>
          </div>

          {/* Split Preview Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left: PDF / Text Question Document Preview */}
            <div
              className={`${
                expandedPdf ? 'xl:col-span-12' : 'xl:col-span-7'
              } bg-white border border-slate-200 rounded-[2rem] overflow-hidden flex flex-col`}
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-violet-600 shrink-0" />
                  <span className="font-bold text-sm text-slate-900 truncate">
                    Naskah Soal — {activeExam.judul}
                  </span>
                  {pdfInfo.source !== 'none' && (
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                        pdfInfo.source === 'kelas'
                          ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {pdfInfo.source === 'kelas' ? `Naskah Kelas ${activeKelasLabel}` : 'Naskah Umum'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {examTextSoals.length > 0 && (
                    <div className="inline-flex bg-white border border-slate-200 rounded-xl p-0.5">
                      <button
                        type="button"
                        onClick={() => setContentMode('pdf')}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                          contentMode === 'pdf' ? 'bg-violet-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => setContentMode('teks')}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                          contentMode === 'teks' ? 'bg-violet-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        Teks ({examTextSoals.length})
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setExpandedPdf(prev => !prev)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-violet-400 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    {expandedPdf ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5" /> Normal
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5" /> Perbesar
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className={`bg-slate-100/70 p-3 ${expandedPdf ? 'h-[78vh]' : 'h-[620px]'}`}>
                {contentMode === 'teks' && examTextSoals.length > 0 ? (
                  <div className="h-full overflow-y-auto custom-scrollbar space-y-3 pr-1">
                    {examTextSoals.map((s, idx) => (
                      <div key={s.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold bg-violet-50 text-violet-700 border border-violet-200 px-2.5 py-1 rounded-lg">
                            Soal No. {s.nomor || idx + 1}
                          </span>
                          {showKunci && s.jawaban_benar && (
                            <span className="text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-lg">
                              Kunci: {s.jawaban_benar}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                          {s.pertanyaan || '-'}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                          {(['A', 'B', 'C', 'D', 'E'] as const).map(letter => {
                            const field = `opsi_${letter.toLowerCase()}` as keyof TextSoalDoc;
                            const val = s[field];
                            if (!val) return null;
                            const isKey = showKunci && parseAnswerOptions(s.jawaban_benar).includes(letter);
                            return (
                              <div
                                key={letter}
                                className={`p-2.5 rounded-xl border ${
                                  isKey
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                                    : 'bg-slate-50 border-slate-200 text-slate-700'
                                }`}
                              >
                                <span className="font-bold mr-1.5">{letter}.</span>
                                {String(val)}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : pdfInfo.embedUrl ? (
                  <iframe
                    src={pdfInfo.embedUrl}
                    title={`Preview Naskah Soal ${activeExam.judul || ''}`}
                    className="w-full h-full bg-white rounded-xl border border-slate-200"
                  />
                ) : (
                  <div className="w-full h-full bg-white rounded-xl border border-dashed border-slate-300 flex flex-col items-center justify-center text-center p-6">
                    <FileText className="w-10 h-10 text-slate-300 mb-3" />
                    <p className="text-sm font-bold text-slate-700">
                      Naskah PDF Belum Tersedia untuk Kelas {activeKelasLabel}
                    </p>
                    <p className="text-xs text-slate-500 max-w-sm mt-1">
                      Admin belum mengisi tautan file PDF soal utama maupun tautan khusus Kelas {activeKelasLabel} pada menu Bank Ujian.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Structure, Materi & Answer Key Preview */}
            <div
              className={`${
                expandedPdf ? 'xl:col-span-12' : 'xl:col-span-5'
              } bg-white border border-slate-200 rounded-[2rem] overflow-hidden flex flex-col`}
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/70">
                <div>
                  <h4 className="font-bold text-sm text-slate-900">Struktur Soal & Materi</h4>
                  <p className="text-[11px] text-slate-500">
                    Pratinjau lembar jawab & kunci Kelas {activeKelasLabel}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowKunci(prev => !prev)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                    showKunci
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-violet-400'
                  }`}
                >
                  {showKunci ? (
                    <>
                      <Eye className="w-3.5 h-3.5" /> Kunci Tampil
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3.5 h-3.5" /> Kunci Disembunyikan
                    </>
                  )}
                </button>
              </div>

              {/* Filter by Materi / TP */}
              {materiList.length > 0 && (
                <div className="px-4 py-3 border-b border-slate-100 bg-white flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1 mr-1">
                    <Tag className="w-3 h-3 text-violet-500" /> Materi:
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedMateri('')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                      selectedMateri === ''
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-violet-300'
                    }`}
                  >
                    Semua ({allQuestionItems.length})
                  </button>
                  {materiList.map(m => {
                    const count = allQuestionItems.filter(item => item.materi === m).length;
                    const active = selectedMateri === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSelectedMateri(active ? '' : m)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors max-w-[200px] truncate ${
                          active
                            ? 'bg-violet-600 text-white border-violet-600'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-violet-300'
                        }`}
                        title={m}
                      >
                        {m} ({count})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Question Number List */}
              <div className="p-4 max-h-[540px] overflow-y-auto custom-scrollbar space-y-2.5 bg-slate-50/40">
                {visibleQuestionItems.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-8">
                    Jumlah soal PG belum dikonfigurasi pada ujian ini.
                  </p>
                ) : (
                  visibleQuestionItems.map(item => {
                    const isComplex = item.jenisSoal === 'PG_KOMPLEKS';
                    const keyOpts = parseAnswerOptions(item.kunci);
                    return (
                      <div
                        key={item.nomor}
                        className={`bg-white p-3 rounded-2xl border ${
                          isComplex ? 'border-indigo-200/80' : 'border-slate-200'
                        } space-y-2`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`text-xs font-bold px-2.5 py-1 rounded-lg shrink-0 ${
                                isComplex
                                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                  : 'bg-slate-100 text-slate-800 border border-slate-200'
                              }`}
                            >
                              No. {item.nomor}
                            </span>
                            <span
                              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md shrink-0 ${
                                isComplex
                                  ? 'bg-indigo-600/10 text-indigo-700'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {isComplex ? 'PG Kompleks' : 'PG'}
                            </span>
                            {item.bobot > 1 && (
                              <span className="text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded-md shrink-0">
                                Bobot {item.bobot}
                              </span>
                            )}
                          </div>

                          <span
                            className="text-[11px] text-slate-500 font-medium truncate max-w-[160px]"
                            title={item.materi}
                          >
                            {item.materi}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {item.opsiList.map(opt => {
                              const isKey = showKunci && keyOpts.includes(opt);
                              if (isComplex) {
                                return (
                                  <span
                                    key={opt}
                                    className={`h-7 min-w-[32px] px-2 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 ${
                                      isKey
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'bg-slate-50 text-slate-500 border-slate-200'
                                    }`}
                                  >
                                    {isKey && <Check className="w-3 h-3 stroke-[3]" />}
                                    {opt}
                                  </span>
                                );
                              }
                              return (
                                <span
                                  key={opt}
                                  className={`w-7 h-7 rounded-full border text-xs font-bold inline-flex items-center justify-center ${
                                    isKey
                                      ? 'bg-violet-600 text-white border-violet-600'
                                      : 'bg-slate-50 text-slate-500 border-slate-200'
                                  }`}
                                >
                                  {opt}
                                </span>
                              );
                            })}
                          </div>

                          {showKunci && (
                            <span
                              className={`text-[11px] font-bold shrink-0 ${
                                item.kunci ? 'text-emerald-700' : 'text-slate-400 italic'
                              }`}
                            >
                              {item.kunci ? `Kunci: ${item.kunci}` : 'Belum diset'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}

                {/* Essay preview items if configured */}
                {Number(activeExam.jml_essay) > 0 && (
                  <div className="pt-2 space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 px-1">
                      Bagian Essay ({activeExam.jml_essay} Soal)
                    </p>
                    {Array.from({ length: Number(activeExam.jml_essay) || 0 }).map((_, idx) => (
                      <div
                        key={`essay-${idx + 1}`}
                        className="bg-white p-3 rounded-2xl border border-violet-200/70 flex items-center justify-between"
                      >
                        <span className="text-xs font-bold bg-violet-50 text-violet-700 border border-violet-200 px-2.5 py-1 rounded-lg">
                          Essay No. {(Number(activeExam.jml_soal) || 0) + idx + 1}
                        </span>
                        <span className="text-[11px] text-slate-500 font-medium">
                          Isian / Uraian (Koreksi Manual Guru)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
