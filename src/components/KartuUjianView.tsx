import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { toast } from './ui/Toast';
import {
  CARDS_PER_PAGE,
  KartuStudentRecord,
  KartuUjianSettings,
  PAPER_SPECS,
  PaperSize,
  filterStudentsForCards,
  getPaperSpec,
  isImageDataUrlWithinLimit,
  mergeKartuSettings,
  paginateCards
} from '../lib/kartuUjian';
import { KartuUjianCard } from './KartuUjianCard';
import {
  Settings,
  Printer,
  Upload,
  Trash2,
  Save,
  Search,
  CheckSquare,
  Square,
  FileSpreadsheet,
  Users,
  Eye,
  CreditCard
} from 'lucide-react';

const JENIS_UJIAN_PRESETS = [
  'Berbasis Komputer (CBT)',
  'Penilaian Tengah Semester (PTS)',
  'Penilaian Akhir Semester (PAS)',
  'Asesmen Sumatif Akhir Semester (ASAS)',
  'Asesmen Sumatif Akhir Tahun (ASAT)',
  'Ujian Sekolah (US)',
  'Try Out Ujian'
];

const SAMPLE_PREVIEW_STUDENTS: KartuStudentRecord[] = Array.from({ length: 10 }, (_, idx) => ({
  id: `sample_${idx + 1}`,
  nama: [
    'Ahmad Fauzan',
    'Aisyah Putri Ramadhani',
    'Bagas Pratama',
    'Citra Lestari',
    'Dimas Saputra',
    'Fathimah Az-Zahra',
    'Hafidz Ramadhan',
    'Nabila Khairunnisa',
    'Rizky Maulana',
    'Siti Nurhaliza'
  ][idx],
  nis: `20250${String(idx + 1).padStart(2, '0')}`,
  username: `siswa${String(idx + 1).padStart(2, '0')}`,
  password: `CBT${1021 + idx}`,
  id_kelas: 'CONTOH'
}));

/**
 * Resizes and compresses an uploaded image file on canvas so it stays lightweight for Firestore.
 * Preserves transparent PNG when keepTransparency is true (e.g. principal signature or school logo).
 */
async function compressImageFile(
  file: File,
  maxWidth: number,
  maxHeight: number,
  keepTransparency: boolean
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File bukan gambar yang valid'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia'));
          return;
        }
        if (!keepTransparency) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);

        const mime = keepTransparency ? 'image/png' : 'image/jpeg';
        let dataUrl = canvas.toDataURL(mime, 0.85);
        if (!isImageDataUrlWithinLimit(dataUrl, 250_000)) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function KartuUjianView() {
  const { settings: globalSettings } = useApp();
  const [activeTab, setActiveTab] = useState<'pengaturan' | 'cetak'>('pengaturan');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [kartuSettings, setKartuSettings] = useState<KartuUjianSettings>(() =>
    mergeKartuSettings(null, globalSettings)
  );

  // Student & class data from Firestore
  const [siswaList, setSiswaList] = useState<KartuStudentRecord[]>([]);
  const [kelasList, setKelasList] = useState<{ id: string; nama?: string }[]>([]);

  // Print filters & selection
  const [filterKelas, setFilterKelas] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null);
  const [showSampleGrid, setShowSampleGrid] = useState<boolean>(false);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const ttdInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let isMounted = true;
    const loadKartuSettings = async () => {
      setLoading(true);
      try {
        const res = await api.call('get_kartu_settings');
        if (isMounted) {
          setKartuSettings(mergeKartuSettings(res.success ? res.data : null, globalSettings));
        }
      } catch {
        if (isMounted) {
          setKartuSettings(mergeKartuSettings(null, globalSettings));
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    loadKartuSettings();
    return () => {
      isMounted = false;
    };
  }, [globalSettings]);

  useEffect(() => {
    let isMounted = true;
    let unsubSiswa: (() => void) | null = null;
    let unsubKelas: (() => void) | null = null;

    api
      .subscribe('get_siswa', {}, (rows: KartuStudentRecord[]) => {
        if (isMounted) setSiswaList(rows || []);
      })
      .then((u) => {
        if (!isMounted) {
          if (typeof u === 'function') u();
          return;
        }
        unsubSiswa = typeof u === 'function' ? u : null;
      })
      .catch(() => {});

    api
      .subscribe('get_kelas', {}, (rows: { id: string; nama?: string }[]) => {
        if (isMounted) setKelasList(rows || []);
      })
      .then((u) => {
        if (!isMounted) {
          if (typeof u === 'function') u();
          return;
        }
        unsubKelas = typeof u === 'function' ? u : null;
      })
      .catch(() => {});

    return () => {
      isMounted = false;
      if (unsubSiswa) unsubSiswa();
      if (unsubKelas) unsubKelas();
    };
  }, []);

  const kelasMap = useMemo(() => {
    const m = new Map<string, string>();
    kelasList.forEach(k => m.set(k.id, k.nama || k.id));
    return m;
  }, [kelasList]);

  // Filtered students for the table/selection list
  const visibleStudents = useMemo(
    () =>
      filterStudentsForCards({
        students: siswaList,
        kelasId: filterKelas,
        search: searchQuery
      }),
    [siswaList, filterKelas, searchQuery]
  );

  // Students actually queued to print (if selectedIds is null, all visibleStudents are selected)
  const studentsToPrint = useMemo(() => {
    if (siswaList.length === 0 && showSampleGrid) {
      return SAMPLE_PREVIEW_STUDENTS;
    }
    if (selectedIds === null) return visibleStudents;
    return visibleStudents.filter(s => selectedIds.has(s.id));
  }, [siswaList.length, showSampleGrid, selectedIds, visibleStudents]);

  const activePaperSpec = getPaperSpec(kartuSettings.ukuran_kertas);
  const paginatedSheets = useMemo(
    () => paginateCards(studentsToPrint, activePaperSpec.cardsPerPage),
    [studentsToPrint, activePaperSpec.cardsPerPage]
  );

  const handleUploadImage = async (
    file: File | undefined,
    field: 'logo_kop' | 'ttd_kepala_sekolah'
  ) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast('Harap pilih file gambar (PNG / JPG / WEBP).', 'warning');
      return;
    }
    try {
      const maxW = field === 'ttd_kepala_sekolah' ? 420 : 280;
      const maxH = field === 'ttd_kepala_sekolah' ? 220 : 280;
      const compressed = await compressImageFile(file, maxW, maxH, true);
      if (!isImageDataUrlWithinLimit(compressed, 300_000)) {
        toast('Ukuran gambar terlalu besar. Gunakan gambar beresolusi lebih kecil.', 'error');
        return;
      }
      setKartuSettings(prev => ({ ...prev, [field]: compressed }));
      toast(
        field === 'ttd_kepala_sekolah'
          ? 'Gambar TTD Kepala Sekolah berhasil diunggah. Klik Simpan Pengaturan.'
          : 'Logo / Kop kartu berhasil diunggah. Klik Simpan Pengaturan.',
        'success'
      );
    } catch (err: any) {
      toast(err?.message || 'Gagal memproses gambar.', 'error');
    }
  };

  const handleSaveSettings = async (e?: { preventDefault: () => void }) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const res = await api.call('save_kartu_settings', kartuSettings);
      if (res.success) {
        toast('Pengaturan kartu ujian berhasil disimpan!', 'success');
      } else {
        toast('Gagal menyimpan pengaturan: ' + (res.message || ''), 'error');
      }
    } catch (err: any) {
      toast('Error: ' + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPaperSwitch = async (size: PaperSize) => {
    const nextSettings: KartuUjianSettings = { ...kartuSettings, ukuran_kertas: size };
    setKartuSettings(nextSettings);
    try {
      await api.call('save_kartu_settings', nextSettings);
    } catch {
      // Keep local choice active even if background sync fails
    }
  };

  const toggleSelectStudent = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev === null ? visibleStudents.map(s => s.id) : Array.from(prev));
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isAllVisibleSelected =
    visibleStudents.length > 0 &&
    (selectedIds === null || visibleStudents.every(s => selectedIds.has(s.id)));

  const handleToggleSelectAll = () => {
    if (isAllVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(null);
    }
  };

  const handlePrint = () => {
    if (studentsToPrint.length === 0) {
      toast('Belum ada siswa yang dipilih untuk dicetak.', 'warning');
      return;
    }
    window.print();
  };

  const previewSampleStudent: KartuStudentRecord =
    siswaList[0] || SAMPLE_PREVIEW_STUDENTS[0];
  const previewSampleKelas =
    siswaList[0]?.id_kelas
      ? kelasMap.get(siswaList[0].id_kelas) || siswaList[0].id_kelas
      : 'VII A';

  if (loading) {
    return (
      <div className="w-full max-w-6xl mx-auto py-20 flex flex-col items-center justify-center text-slate-400">
        <div className="w-9 h-9 border-4 border-violet-500 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-sm font-medium">Memuat modul Kartu Ujian...</p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      {/* Dynamic @page size rule strictly matching A4 (210x297mm) or F4 (215x330mm) */}
      <style>{`
        @page {
          size: ${activePaperSpec.widthMm}mm ${activePaperSpec.heightMm}mm;
          margin: 0;
        }
      `}</style>

      {/* Top Header & Sub-Menu Tabs (hidden on print) */}
      <div className="print:hidden bg-white border border-slate-200 rounded-3xl sm:rounded-[2rem] p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <div className="w-11 h-11 sm:w-12 sm:h-12 bg-violet-500/10 text-violet-600 border border-violet-500/20 rounded-xl flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">Kartu Ujian</h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Atur kop, identitas ujian, TTD kepala sekolah, dan cetak {CARDS_PER_PAGE} kartu per lembar ({activePaperSpec.id})
            </p>
          </div>
        </div>

        <div
          className="flex flex-wrap sm:inline-flex bg-slate-100 p-1.5 rounded-2xl border border-slate-200 w-full md:w-auto gap-1"
          role="tablist"
          aria-label="Submenu Kartu Ujian"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'pengaturan'}
            onClick={() => setActiveTab('pengaturan')}
            className={`flex-1 md:flex-none justify-center px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 sm:gap-2 transition-all cursor-pointer ${
              activeTab === 'pengaturan'
                ? 'bg-violet-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Pengaturan</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cetak'}
            onClick={() => setActiveTab('cetak')}
            className={`flex-1 md:flex-none justify-center px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 sm:gap-2 transition-all cursor-pointer ${
              activeTab === 'cetak'
                ? 'bg-violet-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>Cetak Kartu</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                activeTab === 'cetak' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {siswaList.length}
            </span>
          </button>
        </div>
      </div>

      {/* TAB 1: PENGATURAN KARTU UJIAN */}
      {activeTab === 'pengaturan' && (
        <div className="print:hidden grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-start">
          <form
            onSubmit={handleSaveSettings}
            className="xl:col-span-7 bg-white border border-slate-200 rounded-3xl sm:rounded-[2rem] p-4 sm:p-6 md:p-8 space-y-6 sm:space-y-7"
          >
            {/* Section 1: Header & Kop Kartu */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h4 className="text-base font-bold text-slate-900">1. Kop, Header & Identitas Ujian</h4>
                  <p className="text-xs text-slate-500">Teks ini akan tampil di bagian atas setiap kartu peserta ujian</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    Header Kartu
                  </label>
                  <input
                    type="text"
                    value={kartuSettings.header_kartu}
                    onChange={e => setKartuSettings({ ...kartuSettings, header_kartu: e.target.value })}
                    placeholder="KARTU PESERTA UJIAN"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    Kop Kartu (Instansi / Yayasan)
                  </label>
                  <input
                    type="text"
                    value={kartuSettings.kop_kartu}
                    onChange={e => setKartuSettings({ ...kartuSettings, kop_kartu: e.target.value })}
                    placeholder="YAYASAN PENDIDIKAN ISLAM"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    Nama Sekolah
                  </label>
                  <input
                    type="text"
                    required
                    value={kartuSettings.nama_sekolah}
                    onChange={e => setKartuSettings({ ...kartuSettings, nama_sekolah: e.target.value })}
                    placeholder="SMP ISLAM ASSYAFIIYAH"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    Nama Ujian
                  </label>
                  <input
                    type="text"
                    required
                    value={kartuSettings.nama_ujian}
                    onChange={e => setKartuSettings({ ...kartuSettings, nama_ujian: e.target.value })}
                    placeholder="PENILAIAN AKHIR SEMESTER (PAS)"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    Jenis Ujian
                  </label>
                  <input
                    type="text"
                    list="jenis-ujian-presets"
                    value={kartuSettings.jenis_ujian}
                    onChange={e => setKartuSettings({ ...kartuSettings, jenis_ujian: e.target.value })}
                    placeholder="Berbasis Komputer (CBT)"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                  <datalist id="jenis-ujian-presets">
                    {JENIS_UJIAN_PRESETS.map(p => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    Tahun Pelajaran
                  </label>
                  <input
                    type="text"
                    value={kartuSettings.tahun_pelajaran}
                    onChange={e => setKartuSettings({ ...kartuSettings, tahun_pelajaran: e.target.value })}
                    placeholder="2025/2026"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                </div>
              </div>

              {/* Logo Kop Upload */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2">
                  Logo Kop Kartu (Opsional)
                </label>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                    {kartuSettings.logo_kop ? (
                      <img src={kartuSettings.logo_kop} alt="Logo Kop" className="w-12 h-12 object-contain" />
                    ) : (
                      <span className="text-[10px] font-bold text-slate-400">LOGO</span>
                    )}
                  </div>
                  <div className="flex-1 flex flex-wrap items-center gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={e => {
                        handleUploadImage(e.target.files?.[0], 'logo_kop');
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:border-violet-500 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" /> Upload Logo Kop
                    </button>
                    {kartuSettings.logo_kop && (
                      <button
                        type="button"
                        onClick={() => setKartuSettings({ ...kartuSettings, logo_kop: '' })}
                        className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Hapus
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Pengaturan Kertas (10 Kartu/Lembar) */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div>
                <h4 className="text-base font-bold text-slate-900">2. Pengaturan Kertas Cetak</h4>
                <p className="text-xs text-slate-500">
                  Tata letak otomatis terkunci <strong>2 kolom × 5 baris = {CARDS_PER_PAGE} kartu ujian per lembar</strong> untuk A4 maupun F4
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Ukuran Kertas Cetak">
                {(['A4', 'F4'] as PaperSize[]).map(size => {
                  const spec = PAPER_SPECS[size];
                  const active = kartuSettings.ukuran_kertas === size;
                  return (
                    <button
                      key={size}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setKartuSettings({ ...kartuSettings, ukuran_kertas: size })}
                      className={`p-4 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                        active
                          ? 'bg-violet-50/70 border-violet-600 shadow-xs'
                          : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-sm text-slate-900">Kertas {spec.id}</span>
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                            active ? 'bg-violet-600 text-white' : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {spec.cardsPerPage} Kartu / Lembar
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 font-medium">{spec.label}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Grid {spec.cols} kolom × {spec.rows} baris (Portrait)
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section 3: TTD Kepala Sekolah */}
            <div className="space-y-4 pt-2 border-t border-slate-100">
              <div>
                <h4 className="text-base font-bold text-slate-900">3. Pengaturan Tanda Tangan Kepala Sekolah</h4>
                <p className="text-xs text-slate-500">
                  Nama dan gambar tanda tangan yang diunggah akan otomatis muncul di setiap kartu siswa
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    Nama Kepala Sekolah
                  </label>
                  <input
                    type="text"
                    value={kartuSettings.nama_kepala_sekolah}
                    onChange={e => setKartuSettings({ ...kartuSettings, nama_kepala_sekolah: e.target.value })}
                    placeholder="Contoh: H. Ahmad Fauzi, S.Pd., M.Pd"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    NIP Kepala Sekolah (Opsional)
                  </label>
                  <input
                    type="text"
                    value={kartuSettings.nip_kepala_sekolah}
                    onChange={e => setKartuSettings({ ...kartuSettings, nip_kepala_sekolah: e.target.value })}
                    placeholder="19750101 200501 1 001"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    Jabatan Penandatangan
                  </label>
                  <input
                    type="text"
                    value={kartuSettings.jabatan_ttd}
                    onChange={e => setKartuSettings({ ...kartuSettings, jabatan_ttd: e.target.value })}
                    placeholder="Kepala Sekolah"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                    Kota & Tanggal (Opsional)
                  </label>
                  <input
                    type="text"
                    value={kartuSettings.kota_tanggal}
                    onChange={e => setKartuSettings({ ...kartuSettings, kota_tanggal: e.target.value })}
                    placeholder="Bekasi, 2 Desember 2026"
                    className="w-full bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
                  />
                </div>
              </div>

              {/* Upload TTD Kepala Sekolah */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2">
                  Upload TTD Kepala Sekolah (PNG transparan disarankan)
                </label>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <div className="w-36 h-16 rounded-xl bg-white border border-dashed border-slate-300 flex items-center justify-center overflow-hidden p-1.5 shrink-0">
                    {kartuSettings.ttd_kepala_sekolah ? (
                      <img
                        src={kartuSettings.ttd_kepala_sekolah}
                        alt="Pratinjau TTD Kepala Sekolah"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-[11px] font-medium text-slate-400">Belum ada TTD</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={ttdInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={e => {
                        handleUploadImage(e.target.files?.[0], 'ttd_kepala_sekolah');
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => ttdInputRef.current?.click()}
                      className="px-4 py-2 rounded-xl bg-violet-50 border border-violet-200 hover:bg-violet-100 text-violet-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" /> Upload Gambar TTD
                    </button>
                    {kartuSettings.ttd_kepala_sekolah && (
                      <button
                        type="button"
                        onClick={() => setKartuSettings({ ...kartuSettings, ttd_kepala_sekolah: '' })}
                        className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Hapus TTD
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <button
                type="submit"
                disabled={saving}
                className="bg-violet-600 hover:bg-violet-700 text-white font-semibold py-3 px-7 rounded-full flex items-center gap-2 btn-touch shadow-[0_4px_15px_rgba(139,92,246,0.3)] text-sm disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan Kartu'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('cetak')}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-3 px-5 rounded-full flex items-center gap-2 text-sm transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" /> Lanjut ke Cetak Kartu
              </button>
            </div>
          </form>

          {/* Right Column: Live Card Preview */}
          <div className="xl:col-span-5 xl:sticky xl:top-4 bg-white border border-slate-200 rounded-[2rem] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Eye className="w-4 h-4 text-violet-600" /> Pratinjau Kartu Ujian
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tampilan real-time sesuai pengaturan yang diisi
                </p>
              </div>
              <span className="text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-1 rounded-xl shrink-0">
                {activePaperSpec.id} · 10/Lembar
              </span>
            </div>

            <div className="bg-slate-100/80 border border-slate-200 rounded-2xl p-4 sm:p-5 flex items-center justify-center">
              <KartuUjianCard
                student={previewSampleStudent}
                kelasName={previewSampleKelas}
                settings={kartuSettings}
                paperSize={kartuSettings.ukuran_kertas}
                isPreview
              />
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs text-slate-600 space-y-1.5">
              <p className="font-bold text-slate-800">Ringkasan Tata Letak Cetak</p>
              <p>• Ukuran Kertas Aktif: <strong>{activePaperSpec.label}</strong></p>
              <p>• Kapasitas Per Lembar: <strong>{CARDS_PER_PAGE} kartu ujian (2 kolom × 5 baris)</strong></p>
              <p>• Data Siswa Tersedia: <strong>{siswaList.length} siswa</strong> ({Math.ceil(siswaList.length / CARDS_PER_PAGE)} lembar kertas)</p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CETAK KARTU UJIAN */}
      {activeTab === 'cetak' && (
        <div className="space-y-6">
          {/* Print Filter & Action Controls (hidden on print) */}
          <div className="print:hidden bg-white border border-slate-200 rounded-[2rem] p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Filter Kelas"
                  value={filterKelas}
                  onChange={e => {
                    setFilterKelas(e.target.value);
                    setSelectedIds(null);
                  }}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-700 outline-none focus:border-violet-500 cursor-pointer"
                >
                  <option value="">Semua Kelas</option>
                  {kelasList.map(k => (
                    <option key={k.id} value={k.id}>
                      {k.nama || k.id}
                    </option>
                  ))}
                </select>

                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Cari nama, username, NIS..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-800 outline-none focus:bg-white focus:border-violet-500"
                  />
                </div>

                {/* Quick A4 / F4 paper switcher */}
                <div
                  className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200"
                  role="group"
                  aria-label="Pilih Kertas Cetak"
                >
                  {(['A4', 'F4'] as PaperSize[]).map(size => (
                    <button
                      key={size}
                      type="button"
                      aria-pressed={kartuSettings.ukuran_kertas === size}
                      onClick={() => handleQuickPaperSwitch(size)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        kartuSettings.ukuran_kertas === size
                          ? 'bg-violet-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {size} (10/Lembar)
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <div className="text-xs font-semibold bg-slate-100 border border-slate-200 text-slate-700 px-3.5 py-2 rounded-xl flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-violet-600" />
                  <span>
                    {studentsToPrint.length} Kartu · {paginatedSheets.length} Lembar {activePaperSpec.id}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handlePrint}
                  disabled={studentsToPrint.length === 0}
                  className="bg-violet-600 hover:bg-violet-700 text-white font-semibold px-6 py-2.5 rounded-full flex items-center gap-2 text-sm btn-touch shadow-[0_4px_15px_rgba(139,92,246,0.3)] disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" /> Cetak Kartu ({activePaperSpec.id})
                </button>
              </div>
            </div>

            {/* Student Picker Table */}
            {siswaList.length > 0 ? (
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleToggleSelectAll}
                    className="flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-violet-700 cursor-pointer"
                  >
                    {isAllVisibleSelected ? (
                      <CheckSquare className="w-4 h-4 text-violet-600" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400" />
                    )}
                    <span>
                      {isAllVisibleSelected ? 'Batalkan Pilih Semua' : 'Pilih Semua'} ({visibleStudents.length} siswa)
                    </span>
                  </button>
                  <span className="text-xs text-slate-500">
                    Dipilih untuk dicetak: <strong className="text-slate-800">{studentsToPrint.length}</strong> siswa
                  </span>
                </div>
                <div className="max-h-56 overflow-y-auto custom-scrollbar divide-y divide-slate-100">
                  {visibleStudents.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-400">
                      Tidak ada siswa yang sesuai dengan filter pencarian.
                    </div>
                  ) : (
                    visibleStudents.map(s => {
                      const checked = selectedIds === null || selectedIds.has(s.id);
                      const kName = s.id_kelas ? kelasMap.get(s.id_kelas) || s.id_kelas : '-';
                      return (
                        <label
                          key={s.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 px-4 py-3 hover:bg-slate-50 cursor-pointer text-xs sm:text-sm"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSelectStudent(s.id)}
                              className="w-4 h-4 accent-violet-600 rounded cursor-pointer shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800 truncate">{s.nama || '-'}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                Kelas: {kName} {s.nis ? `· NIS: ${s.nis}` : ''}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pl-7 sm:pl-0 shrink-0 font-mono text-[11px]">
                            <span className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-slate-700">
                              User: <strong>{s.username || '-'}</strong>
                            </span>
                            <span className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-slate-700">
                              Pass: <strong>{s.password || '-'}</strong>
                            </span>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-slate-50 border border-dashed border-slate-300 rounded-2xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 text-slate-500 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-800">Belum ada data siswa di menu Data Siswa</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tambahkan siswa terlebih dahulu pada menu <strong>Data Siswa</strong>, atau aktifkan pratinjau contoh 10 kartu di bawah untuk melihat hasil cetak {activePaperSpec.id}.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSampleGrid(prev => !prev)}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition-colors shrink-0 cursor-pointer ${
                    showSampleGrid
                      ? 'bg-violet-600 text-white border-violet-600'
                      : 'bg-white text-violet-700 border-violet-200 hover:bg-violet-50'
                  }`}
                >
                  {showSampleGrid ? 'Tutup Contoh 10 Kartu' : 'Pratinjau Layout 10 Kartu (1 Lembar)'}
                </button>
              </div>
            )}
          </div>

          {/* Printable Paper Sheets — STRICTLY 10 cards (2 cols x 5 rows) per A4/F4 page */}
          {paginatedSheets.length > 0 && (
            <div className="kartu-print-area space-y-6">
              {paginatedSheets.map((sheetStudents, sheetIdx) => (
                <div key={sheetIdx} className="flex flex-col items-center">
                  <div className="print:hidden w-full flex items-center justify-between mb-2 px-2">
                    <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                      Lembar {sheetIdx + 1} dari {paginatedSheets.length} — Kertas {activePaperSpec.label}
                      {siswaList.length === 0 && showSampleGrid ? ' (Data Contoh)' : ''}
                    </span>
                    <span className="text-xs font-semibold text-violet-700 bg-violet-50 border border-violet-200 px-2.5 py-0.5 rounded-lg">
                      {sheetStudents.length} / {CARDS_PER_PAGE} Kartu
                    </span>
                  </div>

                  {/* Sheet container: exact mm dimensions on print & responsive overflow wrapper on screen */}
                  <div className="w-full overflow-x-auto pb-2 print:overflow-visible print:pb-0 flex justify-center">
                    <div
                      data-testid={`kartu-sheet-${sheetIdx + 1}`}
                      className="kartu-print-sheet bg-white border border-slate-300 shadow-lg print:border-0 print:shadow-none shrink-0 box-border"
                      style={{
                        width: `${activePaperSpec.widthMm}mm`,
                        height: `${activePaperSpec.heightMm}mm`,
                        padding: `${activePaperSpec.paddingMm}mm`,
                        display: 'grid',
                        gridTemplateColumns: `repeat(${activePaperSpec.cols}, minmax(0, 1fr))`,
                        gridTemplateRows: `repeat(${activePaperSpec.rows}, minmax(0, 1fr))`,
                        gap: `${activePaperSpec.gapMm}mm`
                      }}
                    >
                      {Array.from({ length: CARDS_PER_PAGE }).map((_, slotIdx) => {
                        const student = sheetStudents[slotIdx];
                        if (!student) {
                          return <div key={`empty-${slotIdx}`} className="w-full h-full" />;
                        }
                        const kName =
                          student.id_kelas === 'CONTOH'
                            ? 'VII A'
                            : student.id_kelas
                              ? kelasMap.get(student.id_kelas) || student.id_kelas
                              : '-';
                        return (
                          <div key={student.id} className="w-full h-full min-w-0 min-h-0">
                            <KartuUjianCard
                              student={student}
                              kelasName={kName}
                              settings={kartuSettings}
                              paperSize={activePaperSpec.id}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
