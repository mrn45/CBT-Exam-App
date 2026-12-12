import { useState, useEffect, useMemo, useCallback } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { toast } from './ui/Toast';
import * as XLSX from 'xlsx';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid
} from 'recharts';
import {
  BarChart3,
  BookOpen,
  Users,
  CheckCircle2,
  AlertTriangle,
  Download,
  Tag,
  Filter,
  RotateCcw,
  Search,
  ChevronDown,
  ChevronUp,
  Award,
  Layers,
  ListChecks,
  GraduationCap
} from 'lucide-react';
import {
  computeComprehensionReport,
  getTeacherScope,
  ComprehensionLevel,
  KelasRecord,
  MapelRecord,
  SiswaRecord,
  UjianRecord,
  NilaiRecord
} from '../lib/comprehension';
import { MateriSoalModal } from './MateriSoalModal';
import { examMatchesAnyClass } from '../lib/examClasses';
import { normalizeId } from '../lib/examMonitoring';

type ActiveTab = 'ringkasan' | 'materi' | 'siswa' | 'soal';
type QuestionSort = 'nomor' | 'terendah' | 'tertinggi';
type StudentSort = 'nama' | 'tertinggi' | 'terendah';

function getLevelStyles(level: ComprehensionLevel) {
  switch (level) {
    case 'sangat_paham':
      return {
        badge: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
        bar: 'bg-emerald-500',
        cell: 'bg-emerald-50/90 text-emerald-800 border-emerald-200',
        hex: '#10b981'
      };
    case 'paham':
      return {
        badge: 'bg-sky-50 text-sky-700 border border-sky-200',
        bar: 'bg-sky-500',
        cell: 'bg-sky-50/90 text-sky-800 border-sky-200',
        hex: '#0ea5e9'
      };
    case 'cukup':
      return {
        badge: 'bg-amber-50 text-amber-700 border border-amber-200',
        bar: 'bg-amber-500',
        cell: 'bg-amber-50/90 text-amber-800 border-amber-200',
        hex: '#f59e0b'
      };
    case 'remedial':
    default:
      return {
        badge: 'bg-rose-50 text-rose-700 border border-rose-200',
        bar: 'bg-rose-500',
        cell: 'bg-rose-50/90 text-rose-800 border-rose-200',
        hex: '#f43f5e'
      };
  }
}

export function PemahamanSiswa() {
  const { user } = useApp();

  const [ujianList, setUjianList] = useState<UjianRecord[]>([]);
  const [kelasList, setKelasList] = useState<KelasRecord[]>([]);
  const [mapelList, setMapelList] = useState<MapelRecord[]>([]);
  const [siswaList, setSiswaList] = useState<SiswaRecord[]>([]);
  const [nilaiList, setNilaiList] = useState<NilaiRecord[]>([]);
  const [cpList, setCpList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [filterMapel, setFilterMapel] = useState('');
  const [filterUjian, setFilterUjian] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterMateri, setFilterMateri] = useState('');

  // Tabs & table interaction
  const [activeTab, setActiveTab] = useState<ActiveTab>('ringkasan');
  const [questionSort, setQuestionSort] = useState<QuestionSort>('nomor');
  const [questionSearch, setQuestionSearch] = useState('');
  const [studentSort, setStudentSort] = useState<StudentSort>('nama');
  const [studentSearch, setStudentSearch] = useState('');
  const [expandedMateri, setExpandedMateri] = useState<Record<string, boolean>>({});
  const [isMateriModalOpen, setIsMateriModalOpen] = useState(false);

  const loadReportData = useCallback(async () => {
    setLoading(true);
    try {
      const [ujianRes, kelasRes, mapelRes, siswaRes, nilaiRes, cpRes] = await Promise.all([
        api.call('get_ujian'),
        api.call('get_kelas'),
        api.call('get_mapel'),
        api.call('get_siswa'),
        api.call('get_rekap'),
        api.call('get_all_cp'),
      ]);
      setUjianList(ujianRes.data || []);
      setKelasList(kelasRes.data || []);
      setMapelList(mapelRes.data || []);
      setSiswaList(siswaRes.data || []);
      setNilaiList(nilaiRes.data || []);
      setCpList(cpRes.data || []);
    } catch (err: any) {
      console.warn('Gagal memuat analisis pemahaman siswa:', err);
      toast('Gagal memuat data analisis pemahaman siswa', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReportData();
  }, [loadReportData]);

  const isTeacher = user?.role === 'Pengawas' || user?.role === 'Guru';
  const teacherMengajar = isTeacher ? user?.mengajar : undefined;
  const teacherScope = useMemo(() => getTeacherScope(teacherMengajar), [teacherMengajar]);

  const scopedMapelList = useMemo(() => {
    if (teacherScope.isAllMapel) return mapelList;
    return mapelList.filter(m => teacherScope.allowedMapel.has(normalizeId(m.id)));
  }, [mapelList, teacherScope]);

  const scopedKelasList = useMemo(() => {
    if (teacherScope.isAllKelas) return kelasList;
    return kelasList.filter(k => teacherScope.allowedKelas.has(normalizeId(k.id)));
  }, [kelasList, teacherScope]);

  const scopedUjianList = useMemo(() => {
    return ujianList.filter(u => {
      const uMapel = normalizeId(u.id_mapel);
      if (!teacherScope.isAllMapel && uMapel && uMapel !== 'ALL' && !teacherScope.allowedMapel.has(uMapel)) {
        return false;
      }
      if (!teacherScope.isAllKelas && u.id_kelas && !examMatchesAnyClass(u.id_kelas, teacherScope.allowedKelas)) {
        return false;
      }
      if (filterMapel && uMapel !== normalizeId(filterMapel)) return false;
      return true;
    });
  }, [ujianList, teacherScope, filterMapel]);

  // Reset dependent filters when parent filter changes
  useEffect(() => {
    if (filterUjian && !scopedUjianList.some(u => normalizeId(u.id) === normalizeId(filterUjian))) {
      setFilterUjian('');
    }
  }, [scopedUjianList, filterUjian]);

  const report = useMemo(() => {
    return computeComprehensionReport({
      ujianList,
      kelasList,
      mapelList,
      siswaList,
      nilaiList,
      mengajar: teacherMengajar,
      filters: {
        idMapel: filterMapel || undefined,
        idUjian: filterUjian || undefined,
        idKelas: filterKelas || undefined,
        materi: filterMateri || undefined
      }
    });
  }, [ujianList, kelasList, mapelList, siswaList, nilaiList, teacherMengajar, filterMapel, filterUjian, filterKelas, filterMateri]);

  useEffect(() => {
    if (filterMateri && !report.availableMateri.includes(filterMateri)) {
      setFilterMateri('');
    }
  }, [report.availableMateri, filterMateri]);

  const displayedQuestions = useMemo(() => {
    const qLower = questionSearch.trim().toLowerCase();
    const filtered = report.questionStats.filter(q => {
      if (!qLower) return true;
      return (
        String(q.materi || '').toLowerCase().includes(qLower) ||
        String(q.judulUjian || '').toLowerCase().includes(qLower) ||
        `no ${q.nomor}`.includes(qLower) ||
        `no. ${q.nomor}`.includes(qLower) ||
        String(q.nomor) === qLower
      );
    });

    const sorted = [...filtered];
    if (questionSort === 'terendah') {
      sorted.sort((a, b) => a.persentase - b.persentase || a.nomor - b.nomor);
    } else if (questionSort === 'tertinggi') {
      sorted.sort((a, b) => b.persentase - a.persentase || a.nomor - b.nomor);
    } else {
      sorted.sort((a, b) => String(a.judulUjian || '').localeCompare(String(b.judulUjian || ''), 'id') || a.nomor - b.nomor);
    }
    return sorted;
  }, [report.questionStats, questionSearch, questionSort]);

  const displayedStudents = useMemo(() => {
    const qLower = studentSearch.trim().toLowerCase();
    const filtered = report.studentStats.filter(s => {
      if (!qLower) return true;
      return (
        String(s.namaSiswa || '').toLowerCase().includes(qLower) ||
        String(s.nis || '').toLowerCase().includes(qLower) ||
        String(s.namaKelas || '').toLowerCase().includes(qLower)
      );
    });

    const sorted = [...filtered];
    if (studentSort === 'tertinggi') {
      sorted.sort((a, b) => b.persentase - a.persentase || String(a.namaSiswa || '').localeCompare(String(b.namaSiswa || ''), 'id'));
    } else if (studentSort === 'terendah') {
      sorted.sort((a, b) => a.persentase - b.persentase || String(a.namaSiswa || '').localeCompare(String(b.namaSiswa || ''), 'id'));
    } else {
      sorted.sort((a, b) => String(a.namaKelas || '').localeCompare(String(b.namaKelas || ''), 'id') || String(a.namaSiswa || '').localeCompare(String(b.namaSiswa || ''), 'id'));
    }
    return sorted;
  }, [report.studentStats, studentSearch, studentSort]);

  const hasActiveFilters = Boolean(filterMapel || filterUjian || filterKelas || filterMateri);

  const handleResetFilters = () => {
    setFilterMapel('');
    setFilterUjian('');
    setFilterKelas('');
    setFilterMateri('');
    setQuestionSearch('');
    setStudentSearch('');
  };

  const handleExportExcel = () => {
    if (report.kelasStats.length === 0 && report.materiStats.length === 0) {
      toast('Belum ada data pemahaman untuk diekspor', 'warning');
      return;
    }

    const wb = XLSX.utils.book_new();

    // Sheet 1: Per Kelas x Materi
    const materiNames = report.materiStats.map(m => m.materi);
    const kelasRows = report.kelasStats.map(k => {
      const row: Record<string, string | number> = {
        Kelas: k.namaKelas,
        'Jumlah Siswa': k.jumlahSiswa,
        'Total Benar': k.totalBenar,
        'Total Soal Dijawab': k.totalKesempatan,
        'Rata-rata Pemahaman (%)': k.persentase,
        Kategori: k.category.label
      };
      materiNames.forEach(mName => {
        const cell = k.perMateri[mName];
        row[`Materi: ${mName} (%)`] = cell ? cell.persentase : '-';
      });
      return row;
    });
    const wsKelas = XLSX.utils.json_to_sheet(kelasRows);
    XLSX.utils.book_append_sheet(wb, wsKelas, 'Per Kelas & Materi');

    // Sheet 2: Per Materi
    const materiRows = report.materiStats.map(m => ({
      Materi: m.materi,
      'Mata Pelajaran': m.namaMapel,
      'Jumlah Soal': m.jumlahSoal,
      'Jumlah Siswa': m.jumlahSiswa,
      'Total Jawaban Benar': m.totalBenar,
      'Total Kesempatan Soal': m.totalKesempatan,
      'Persentase Pemahaman (%)': m.persentase,
      Kategori: m.category.label
    }));
    const wsMateri = XLSX.utils.json_to_sheet(materiRows);
    XLSX.utils.book_append_sheet(wb, wsMateri, 'Per Materi');

    // Sheet 3: Per Siswa & Materi
    if (report.studentStats.length > 0) {
      const studentRows = report.studentStats.map(s => {
        const row: Record<string, string | number> = {
          'Nama Siswa': s.namaSiswa,
          NIS: s.nis || '-',
          Kelas: s.namaKelas,
          'Jumlah Ujian': s.jumlahUjian,
          'Total Benar': s.totalBenar,
          'Total Soal Dijawab': s.totalKesempatan,
          'Rata-rata Pemahaman (%)': s.persentase,
          Kategori: s.category.label
        };
        materiNames.forEach(mName => {
          const cell = s.perMateri[mName];
          row[`Materi: ${mName} (%)`] = cell ? cell.persentase : '-';
        });
        return row;
      });
      const wsSiswa = XLSX.utils.json_to_sheet(studentRows);
      XLSX.utils.book_append_sheet(wb, wsSiswa, 'Per Siswa & Materi');
    }

    // Sheet 4: Per Butir Soal
    if (report.questionStats.length > 0) {
      const soalRows = report.questionStats.map(q => ({
        Ujian: q.judulUjian,
        'Mata Pelajaran': q.namaMapel,
        'No. Soal': q.nomor,
        Materi: q.materi,
        Kunci: q.kunci,
        'Siswa Benar': q.jumlahBenar,
        'Total Siswa': q.totalSiswa,
        'Persentase Pemahaman (%)': q.persentase,
        Kategori: q.category.label,
        'Pilih A': q.distribusiOpsi.A || 0,
        'Pilih B': q.distribusiOpsi.B || 0,
        'Pilih C': q.distribusiOpsi.C || 0,
        'Pilih D': q.distribusiOpsi.D || 0,
        'Pilih E': q.distribusiOpsi.E || 0,
        Kosong: q.distribusiOpsi.kosong || 0
      }));
      const wsSoal = XLSX.utils.json_to_sheet(soalRows);
      XLSX.utils.book_append_sheet(wb, wsSoal, 'Per Butir Soal');
    }

    const fileDate = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `analisis_pemahaman_siswa_${fileDate}.xlsx`);
    toast('Laporan pemahaman siswa berhasil diekspor ke Excel', 'success');
  };

  const hasData = report.summary.totalKesempatan > 0;
  const overallStyle = getLevelStyles(report.summary.category.level);

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      {/* Header & Controls Card */}
      <div className="bg-white border border-slate-200 rounded-3xl sm:rounded-[2rem] p-4 sm:p-6 space-y-4 sm:space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-violet-50 text-violet-600 border border-violet-200/70 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                Persentase Pemahaman Siswa
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-snug">
                Analisis daya serap soal berdasarkan banyaknya jawaban benar siswa per kelas dan per materi.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => setIsMateriModalOpen(true)}
              className="flex-1 sm:flex-none justify-center bg-violet-600 hover:bg-violet-700 text-white text-xs sm:text-sm font-semibold px-4 py-2.5 min-h-[42px] rounded-full flex items-center gap-2 transition-colors shadow-sm cursor-pointer whitespace-nowrap"
            >
              <Tag className="w-4 h-4 shrink-0" />
              Atur Materi Soal
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!hasData}
              className="flex-1 sm:flex-none justify-center bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs sm:text-sm font-semibold px-4 py-2.5 min-h-[42px] rounded-full flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              Export Excel
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="filter-mapel" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Mata Pelajaran
            </label>
            <select
              id="filter-mapel"
              value={filterMapel}
              onChange={e => setFilterMapel(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-violet-500 focus:bg-white transition-colors"
            >
              <option value="">Semua Mapel</option>
              {scopedMapelList.map(m => (
                <option key={m.id} value={m.id}>{m.nama || m.id}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-ujian" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Ujian
            </label>
            <select
              id="filter-ujian"
              value={filterUjian}
              onChange={e => setFilterUjian(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-violet-500 focus:bg-white transition-colors"
            >
              <option value="">Semua Ujian</option>
              {scopedUjianList.map(u => (
                <option key={u.id} value={u.id}>{u.judul || u.id}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-kelas" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Kelas
            </label>
            <select
              id="filter-kelas"
              value={filterKelas}
              onChange={e => setFilterKelas(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-violet-500 focus:bg-white transition-colors"
            >
              <option value="">Semua Kelas</option>
              {scopedKelasList.map(k => (
                <option key={k.id} value={k.id}>{k.nama || k.id}</option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="filter-materi" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Materi / Topik
              </label>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="text-[11px] font-semibold text-violet-600 hover:text-violet-700 flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              )}
            </div>
            <select
              id="filter-materi"
              value={filterMateri}
              onChange={e => setFilterMateri(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-violet-500 focus:bg-white transition-colors"
            >
              <option value="">Semua Materi</option>
              {report.availableMateri.map(mat => (
                <option key={mat} value={mat}>{mat}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Warning if any exam is missing per-question answer keys */}
      {report.summary.examsMissingKeys.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-3.5 flex items-start gap-3 text-amber-800">
          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm leading-relaxed">
            <span className="font-bold">Catatan Kunci Jawaban:</span> Ujian{' '}
            <span className="font-semibold">
              {report.summary.examsMissingKeys.map(e => e.judul).join(', ')}
            </span>{' '}
            belum memiliki kunci jawaban per butir soal. Ringkasan per kelas tetap dihitung dari jumlah jawaban benar (<code className="font-mono text-xs bg-amber-100 px-1 py-0.5 rounded">benar_pg</code>), namun analisis per nomor soal membutuhkan kunci jawaban yang diatur oleh Admin di Bank Ujian.
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-[2rem] p-16 text-center text-slate-500">
          <div className="w-9 h-9 border-4 border-violet-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-medium">Menghitung persentase pemahaman siswa...</p>
        </div>
      ) : !hasData ? (
        <div className="bg-white border border-slate-200 rounded-[2rem] p-12 sm:p-16 text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <BarChart3 className="w-8 h-8" />
          </div>
          <h4 className="text-lg font-bold text-slate-800">Belum Ada Data Jawaban Siswa</h4>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            {hasActiveFilters
              ? 'Tidak ditemukan hasil ujian yang sesuai dengan kombinasi filter yang dipilih. Coba ubah atau reset filter di atas.'
              : 'Persentase pemahaman akan muncul otomatis setelah siswa menyelesaikan ujian pada mata pelajaran dan kelas yang Anda ampu.'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-violet-600 text-white text-sm font-semibold hover:bg-violet-700 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" /> Reset Semua Filter
            </button>
          )}
        </div>
      ) : (
        <>
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Rata-rata Pemahaman
                </span>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${overallStyle.badge}`}>
                  {report.summary.category.shortLabel}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold font-mono text-slate-900">
                  {report.summary.rataRataPemahaman}%
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-2">
                <span className="font-semibold text-slate-700 font-mono">
                  {report.summary.totalBenar}
                </span>{' '}
                benar dari{' '}
                <span className="font-semibold text-slate-700 font-mono">
                  {report.summary.totalKesempatan}
                </span>{' '}
                jawaban ({report.summary.totalSiswaUnik} siswa)
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Kelas Tertinggi
                </span>
                <Award className="w-4 h-4 text-emerald-500 shrink-0" />
              </div>
              <div className="text-lg font-bold text-slate-900 truncate" title={report.summary.kelasTertinggi?.namaKelas}>
                {report.summary.kelasTertinggi?.namaKelas || '-'}
              </div>
              <p className="text-xs text-slate-500 mt-2">
                Pemahaman:{' '}
                <span className="font-bold font-mono text-emerald-600">
                  {report.summary.kelasTertinggi ? `${report.summary.kelasTertinggi.persentase}%` : '-'}
                </span>{' '}
                dari {report.kelasStats.length} kelas
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Materi Terbaik
                </span>
                <CheckCircle2 className="w-4 h-4 text-sky-500 shrink-0" />
              </div>
              <div className="text-lg font-bold text-slate-900 truncate" title={report.summary.materiTerbaik?.materi}>
                {report.summary.materiTerbaik?.materi || '-'}
              </div>
              <p className="text-xs text-slate-500 mt-2">
                Pemahaman:{' '}
                <span className="font-bold font-mono text-sky-600">
                  {report.summary.materiTerbaik ? `${report.summary.materiTerbaik.persentase}%` : '-'}
                </span>{' '}
                ({report.summary.totalMateri} materi)
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Perlu Perhatian
                </span>
                <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
              </div>
              <div className="text-lg font-bold text-slate-900 truncate" title={report.summary.materiPerluPerhatian?.materi}>
                {report.summary.materiPerluPerhatian?.materi || '-'}
              </div>
              <p className="text-xs text-slate-500 mt-2">
                Terendah:{' '}
                <span className="font-bold font-mono text-rose-600">
                  {report.summary.materiPerluPerhatian ? `${report.summary.materiPerluPerhatian.persentase}%` : '-'}
                </span>{' '}
                · {report.summary.jumlahSoalRemedial} soal &lt;50%
              </p>
            </div>
          </div>

          {/* Legend & Tab Navigation */}
          <div className="bg-white border border-slate-200 rounded-[2rem] overflow-hidden">
            <div className="px-5 sm:px-6 pt-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div role="tablist" aria-label="Tampilan analisis pemahaman" className="flex gap-1 sm:gap-2 overflow-x-auto">
                {[
                  { id: 'ringkasan' as const, label: 'Per Kelas & Matriks Materi', icon: Users },
                  { id: 'materi' as const, label: `Per Materi (${report.materiStats.length})`, icon: BookOpen },
                  { id: 'siswa' as const, label: `Per Siswa (${report.studentStats.length})`, icon: GraduationCap },
                  { id: 'soal' as const, label: `Per Butir Soal (${report.questionStats.length})`, icon: ListChecks }
                ].map(tab => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex items-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                        isActive
                          ? 'border-violet-600 text-violet-700'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="hidden xl:flex items-center gap-3 text-[11px] font-semibold pb-2 md:pb-0">
                <span className="flex items-center gap-1.5 text-emerald-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> ≥80% Sangat Paham
                </span>
                <span className="flex items-center gap-1.5 text-sky-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500" /> 65–79% Paham
                </span>
                <span className="flex items-center gap-1.5 text-amber-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> 50–64% Cukup
                </span>
                <span className="flex items-center gap-1.5 text-rose-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> &lt;50% Remedial
                </span>
              </div>
            </div>

            {/* TAB 1: RINGKASAN PER KELAS & MATRIKS MATERI */}
            {activeTab === 'ringkasan' && (
              <div className="p-5 sm:p-6 space-y-8">
                {/* Charts Row */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Chart 1: Pemahaman Per Kelas */}
                  <div className="bg-slate-50/60 border border-slate-200/80 rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h4 className="font-bold text-slate-900 text-base">
                          Persentase Pemahaman Per Kelas
                        </h4>
                        <p className="text-xs text-slate-500">
                          Perbandingan persentase jawaban benar antar kelas
                        </p>
                      </div>
                    </div>
                    <div className="h-[260px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={report.kelasStats}
                          margin={{ top: 10, right: 12, left: -18, bottom: 5 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis
                            dataKey="namaKelas"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 12, fill: '#475569' }}
                          />
                          <YAxis
                            domain={[0, 100]}
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickFormatter={v => `${v}%`}
                          />
                          <Tooltip
                            cursor={{ fill: '#f1f5f9' }}
                            formatter={(value: any, _name: any, props: any) => [
                              `${value}% (${props.payload.totalBenar}/${props.payload.totalKesempatan} benar)`,
                              'Pemahaman'
                            ]}
                            contentStyle={{
                              borderRadius: '0.85rem',
                              border: '1px solid #e2e8f0',
                              boxShadow: '0 10px 25px -5px rgba(0,0,0,0.08)',
                              fontSize: '12px'
                            }}
                          />
                          <Bar dataKey="persentase" radius={[8, 8, 0, 0]} maxBarSize={48}>
                            {report.kelasStats.map(entry => (
                              <Cell
                                key={entry.idKelas}
                                fill={getLevelStyles(entry.category.level).hex}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Chart 2: Pemahaman Per Materi */}
                  <div className="bg-slate-50/60 border border-slate-200/80 rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h4 className="font-bold text-slate-900 text-base">
                          Persentase Pemahaman Per Materi
                        </h4>
                        <p className="text-xs text-slate-500">
                          Penguasaan siswa pada masing-masing materi/topik ujian
                        </p>
                      </div>
                    </div>
                    <div className="h-[260px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={report.materiStats.slice(0, 10)}
                          margin={{ top: 10, right: 12, left: -18, bottom: 5 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis
                            dataKey="materi"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#475569' }}
                            tickFormatter={(val: string) =>
                              val.length > 14 ? `${val.slice(0, 14)}…` : val
                            }
                          />
                          <YAxis
                            domain={[0, 100]}
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickFormatter={v => `${v}%`}
                          />
                          <Tooltip
                            cursor={{ fill: '#f1f5f9' }}
                            formatter={(value: any, _name: any, props: any) => [
                              `${value}% (${props.payload.totalBenar}/${props.payload.totalKesempatan} benar)`,
                              'Pemahaman'
                            ]}
                            contentStyle={{
                              borderRadius: '0.85rem',
                              border: '1px solid #e2e8f0',
                              boxShadow: '0 10px 25px -5px rgba(0,0,0,0.08)',
                              fontSize: '12px'
                            }}
                          />
                          <Bar dataKey="persentase" radius={[8, 8, 0, 0]} maxBarSize={48}>
                            {report.materiStats.slice(0, 10).map(entry => (
                              <Cell
                                key={entry.materi}
                                fill={getLevelStyles(entry.category.level).hex}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>

                {/* Matrix Table: Kelas x Materi */}
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                    <div>
                      <h4 className="font-bold text-slate-900 text-base">
                        Matriks Pemahaman: Kelas × Materi
                      </h4>
                      <p className="text-xs text-slate-500">
                        Persentase jawaban benar setiap kelas pada masing-masing materi. Klik sel untuk memfilter detail butir soal.
                      </p>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-2xl overflow-x-auto custom-scrollbar">
                    <table className="w-full text-left text-sm whitespace-nowrap">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-5 py-3.5 font-bold sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                            Kelas
                          </th>
                          <th className="px-4 py-3.5 font-bold text-center">Siswa</th>
                          {report.materiStats.map(m => (
                            <th key={m.materi} className="px-4 py-3.5 font-bold text-center max-w-[180px]">
                              <div className="truncate" title={m.materi}>{m.materi}</div>
                              <div className="text-[10px] font-medium text-slate-400 normal-case">
                                {m.jumlahSoal} soal
                              </div>
                            </th>
                          ))}
                          <th className="px-5 py-3.5 font-bold text-center bg-violet-50/60 text-violet-700 border-l border-slate-200">
                            Rata-rata Kelas
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {report.kelasStats.map(k => {
                          const kStyle = getLevelStyles(k.category.level);
                          return (
                            <tr key={k.idKelas} className="hover:bg-slate-50/70 transition-colors">
                              <td className="px-5 py-3.5 font-bold text-slate-800 sticky left-0 bg-white border-r border-slate-100">
                                {k.namaKelas}
                              </td>
                              <td className="px-4 py-3.5 text-center font-mono text-xs text-slate-600">
                                {k.jumlahSiswa}
                              </td>
                              {report.materiStats.map(m => {
                                const cell = k.perMateri[m.materi];
                                if (!cell) {
                                  return (
                                    <td key={m.materi} className="px-4 py-3.5 text-center text-slate-300 text-xs">
                                      —
                                    </td>
                                  );
                                }
                                const cellStyle = getLevelStyles(cell.category.level);
                                return (
                                  <td key={m.materi} className="px-3 py-2.5 text-center">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setFilterKelas(k.idKelas === 'UNKNOWN' ? '' : k.idKelas);
                                        setFilterMateri(m.materi);
                                        setActiveTab('soal');
                                      }}
                                      title={`Lihat soal ${m.materi} di kelas ${k.namaKelas}`}
                                      className={`w-full min-w-[84px] px-2.5 py-1.5 rounded-xl border transition-transform hover:scale-[1.03] cursor-pointer ${cellStyle.cell}`}
                                    >
                                      <div className="font-bold font-mono text-sm leading-tight">
                                        {cell.persentase}%
                                      </div>
                                      <div className="text-[10px] opacity-80 font-mono">
                                        {cell.totalBenar}/{cell.totalKesempatan}
                                      </div>
                                    </button>
                                  </td>
                                );
                              })}
                              <td className="px-5 py-3.5 text-center bg-violet-50/30 border-l border-slate-100">
                                <div className="flex flex-col items-center gap-1">
                                  <span className="font-bold font-mono text-slate-900">
                                    {k.persentase}%
                                  </span>
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${kStyle.badge}`}>
                                    {k.totalBenar}/{k.totalKesempatan}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-xs">
                        <tr>
                          <td className="px-5 py-3 font-bold text-slate-700 sticky left-0 bg-slate-50 border-r border-slate-200">
                            Rata-rata Materi
                          </td>
                          <td className="px-4 py-3 text-center font-mono text-slate-600">
                            {report.summary.totalSiswaUnik}
                          </td>
                          {report.materiStats.map(m => (
                            <td key={m.materi} className="px-4 py-3 text-center font-mono font-bold text-slate-800">
                              {m.persentase}%
                            </td>
                          ))}
                          <td className="px-5 py-3 text-center font-mono font-bold text-violet-700 bg-violet-50/60 border-l border-slate-200">
                            {report.summary.rataRataPemahaman}%
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: ANALISIS PER MATERI */}
            {activeTab === 'materi' && (
              <div className="p-5 sm:p-6 space-y-4">
                {report.materiStats.map(m => {
                  const mStyle = getLevelStyles(m.category.level);
                  const isExpanded = expandedMateri[m.materi] !== false; // Expanded by default for clear scanning
                  return (
                    <div
                      key={m.materi}
                      className="border border-slate-200 rounded-2xl overflow-hidden bg-white"
                    >
                      <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50/50">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-bold text-slate-900 text-base truncate">
                              {m.materi}
                            </h4>
                            <span className="text-[11px] font-semibold bg-white border border-slate-200 text-slate-600 px-2.5 py-0.5 rounded-md">
                              {m.namaMapel}
                            </span>
                            <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${mStyle.badge}`}>
                              {m.category.label}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                            <span>{m.jumlahSoal} soal</span>
                            <span>{m.jumlahSiswa} siswa</span>
                            <span className="font-mono font-semibold text-slate-700">
                              {m.totalBenar} / {m.totalKesempatan} jawaban benar
                            </span>
                            {m.soalTersulit && (
                              <span className="text-rose-600 font-medium">
                                Tersulit: No. {m.soalTersulit.nomor} ({m.soalTersulit.persentase}%)
                              </span>
                            )}
                            {m.soalTermudah && m.jumlahSoal > 1 && (
                              <span className="text-emerald-600 font-medium">
                                Termudah: No. {m.soalTermudah.nomor} ({m.soalTermudah.persentase}%)
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-4 shrink-0">
                          <div className="w-36 sm:w-44">
                            <div className="flex justify-between items-baseline mb-1">
                              <span className="text-[11px] font-semibold text-slate-500">Pemahaman</span>
                              <span className="text-base font-bold font-mono text-slate-900">{m.persentase}%</span>
                            </div>
                            <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${mStyle.bar}`}
                                style={{ width: `${m.persentase}%` }}
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMateri(prev => ({ ...prev, [m.materi]: !isExpanded }))
                            }
                            aria-expanded={isExpanded}
                            aria-label={`Tampilkan rincian kelas untuk materi ${m.materi}`}
                            className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="p-5 border-t border-slate-100">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-3">
                            Rincian Pemahaman Per Kelas
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {m.perKelas.map(pk => {
                              const pkStyle = getLevelStyles(pk.category.level);
                              return (
                                <div
                                  key={pk.idKelas}
                                  className="border border-slate-200/80 rounded-xl p-3.5 bg-slate-50/40 space-y-2"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-sm text-slate-800">{pk.namaKelas}</span>
                                    <span className="font-mono font-bold text-sm text-slate-900">
                                      {pk.persentase}%
                                    </span>
                                  </div>
                                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${pkStyle.bar}`}
                                      style={{ width: `${pk.persentase}%` }}
                                    />
                                  </div>
                                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                                    <span className="font-mono">
                                      {pk.totalBenar}/{pk.totalKesempatan} benar ({pk.jumlahSiswa} siswa)
                                    </span>
                                    <span className={`font-bold px-1.5 py-0.5 rounded text-[10px] ${pkStyle.badge}`}>
                                      {pk.category.shortLabel}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* TAB 3: ANALISIS PER SISWA TERHADAP MATERI */}
            {activeTab === 'siswa' && (
              <div className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h4 className="font-bold text-slate-900 text-base">
                      Persentase Pemahaman Setiap Siswa Terhadap Materi
                    </h4>
                    <p className="text-xs text-slate-500">
                      Menampilkan capaian pemahaman individu siswa pada setiap materi ujian. Klik sel materi untuk meninjau butir soal terkait.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <div className="relative flex-1 sm:w-64">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={studentSearch}
                        onChange={e => setStudentSearch(e.target.value)}
                        placeholder="Cari nama siswa, NIS, kelas..."
                        aria-label="Cari siswa"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-sm text-slate-800 outline-none focus:border-violet-500 focus:bg-white"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <Filter className="w-4 h-4 text-slate-400 shrink-0" />
                      <label htmlFor="sort-siswa" className="text-xs font-semibold text-slate-500 shrink-0">
                        Urutkan:
                      </label>
                      <select
                        id="sort-siswa"
                        value={studentSort}
                        onChange={e => setStudentSort(e.target.value as StudentSort)}
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-violet-500"
                      >
                        <option value="nama">Kelas & Nama (A → Z)</option>
                        <option value="tertinggi">Pemahaman Tertinggi</option>
                        <option value="terendah">Pemahaman Terendah (Perlu Perhatian)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {displayedStudents.length === 0 ? (
                  <div className="text-center py-12 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                    <GraduationCap className="w-10 h-10 text-slate-300 mx-auto" />
                    <p className="text-sm font-bold text-slate-700">
                      Tidak ada siswa yang sesuai pencarian
                    </p>
                    <p className="text-xs text-slate-500">
                      Ubah kata kunci pencarian atau reset filter untuk melihat seluruh siswa.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Mobile Card View */}
                    <div className="md:hidden space-y-3">
                      {displayedStudents.map(s => {
                        const sStyle = getLevelStyles(s.category.level);
                        return (
                          <div
                            key={s.idSiswa}
                            className="border border-slate-200 rounded-2xl p-4 bg-white space-y-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 text-sm truncate">
                                  {s.namaSiswa}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-slate-500">
                                  <span className="font-semibold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md">
                                    {s.namaKelas}
                                  </span>
                                  {s.nis && <span className="font-mono">NIS {s.nis}</span>}
                                  <span>· {s.jumlahUjian} ujian</span>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-mono font-bold text-base text-slate-900">
                                  {s.persentase}%
                                </div>
                                <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded ${sStyle.badge}`}>
                                  {s.category.shortLabel}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${sStyle.bar}`}
                                  style={{ width: `${s.persentase}%` }}
                                />
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono">
                                {s.totalBenar} / {s.totalKesempatan} jawaban benar
                              </div>
                            </div>

                            <div className="pt-2 border-t border-slate-100">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                                Pemahaman Per Materi
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {report.materiStats.map(m => {
                                  const cell = s.perMateri[m.materi];
                                  if (!cell) return null;
                                  const cellStyle = getLevelStyles(cell.category.level);
                                  return (
                                    <div
                                      key={m.materi}
                                      className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${cellStyle.cell}`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-xs font-semibold truncate" title={m.materi}>
                                          {m.materi}
                                        </div>
                                        <div className="text-[10px] opacity-80 font-mono">
                                          {cell.totalBenar}/{cell.totalKesempatan} benar
                                        </div>
                                      </div>
                                      <span className="font-mono font-bold text-sm shrink-0">
                                        {cell.persentase}%
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Matrix Table: Siswa x Materi */}
                    <div className="hidden md:block border border-slate-200 rounded-2xl overflow-x-auto custom-scrollbar">
                      <table className="w-full text-left text-sm whitespace-nowrap">
                        <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="px-5 py-3.5 font-bold sticky left-0 bg-slate-50 z-10 border-r border-slate-200 min-w-[210px]">
                              Siswa
                            </th>
                            <th className="px-4 py-3.5 font-bold text-center">Kelas</th>
                            {report.materiStats.map(m => (
                              <th key={m.materi} className="px-4 py-3.5 font-bold text-center max-w-[180px]">
                                <div className="truncate" title={m.materi}>{m.materi}</div>
                                <div className="text-[10px] font-medium text-slate-400 normal-case">
                                  {m.jumlahSoal} soal
                                </div>
                              </th>
                            ))}
                            <th className="px-5 py-3.5 font-bold text-center bg-violet-50/60 text-violet-700 border-l border-slate-200">
                              Rata-rata Siswa
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {displayedStudents.map(s => {
                            const sStyle = getLevelStyles(s.category.level);
                            return (
                              <tr key={s.idSiswa} className="hover:bg-slate-50/70 transition-colors">
                                <td className="px-5 py-3.5 sticky left-0 bg-white border-r border-slate-100">
                                  <div className="font-bold text-slate-800">{s.namaSiswa}</div>
                                  <div className="text-[11px] text-slate-400 font-mono">
                                    {s.nis ? `NIS ${s.nis} · ` : ''}{s.jumlahUjian} ujian
                                  </div>
                                </td>
                                <td className="px-4 py-3.5 text-center">
                                  <span className="inline-block text-xs font-semibold bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">
                                    {s.namaKelas}
                                  </span>
                                </td>
                                {report.materiStats.map(m => {
                                  const cell = s.perMateri[m.materi];
                                  if (!cell) {
                                    return (
                                      <td key={m.materi} className="px-4 py-3.5 text-center text-slate-300 text-xs">
                                        —
                                      </td>
                                    );
                                  }
                                  const cellStyle = getLevelStyles(cell.category.level);
                                  return (
                                    <td key={m.materi} className="px-3 py-2.5 text-center">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setFilterKelas(s.idKelas === 'UNKNOWN' ? '' : s.idKelas);
                                          setFilterMateri(m.materi);
                                          setActiveTab('soal');
                                        }}
                                        title={`${s.namaSiswa} — ${m.materi}: ${cell.persentase}% (${cell.totalBenar}/${cell.totalKesempatan} benar)`}
                                        className={`w-full min-w-[84px] px-2.5 py-1.5 rounded-xl border transition-transform hover:scale-[1.03] cursor-pointer ${cellStyle.cell}`}
                                      >
                                        <div className="font-bold font-mono text-sm leading-tight">
                                          {cell.persentase}%
                                        </div>
                                        <div className="text-[10px] opacity-80 font-mono">
                                          {cell.totalBenar}/{cell.totalKesempatan}
                                        </div>
                                      </button>
                                    </td>
                                  );
                                })}
                                <td className="px-5 py-3.5 text-center bg-violet-50/30 border-l border-slate-100">
                                  <div className="flex flex-col items-center gap-1">
                                    <span className="font-bold font-mono text-slate-900">
                                      {s.persentase}%
                                    </span>
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${sStyle.badge}`}>
                                      {s.totalBenar}/{s.totalKesempatan} · {s.category.shortLabel}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 4: ANALISIS PER BUTIR SOAL */}
            {activeTab === 'soal' && (
              <div className="p-5 sm:p-6 space-y-4">
                {report.questionStats.length === 0 ? (
                  <div className="text-center py-12 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                    <Layers className="w-10 h-10 text-slate-300 mx-auto" />
                    <p className="text-sm font-bold text-slate-700">
                      Analisis per butir soal belum tersedia
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Pastikan ujian sudah memiliki Kunci Jawaban yang diatur pada Bank Ujian agar persentase pemahaman setiap nomor soal dapat dihitung.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Search & Sort Toolbar */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                      <div className="relative flex-1 sm:max-w-xs">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={questionSearch}
                          onChange={e => setQuestionSearch(e.target.value)}
                          placeholder="Cari nomor soal, materi, ujian..."
                          aria-label="Cari butir soal"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-sm text-slate-800 outline-none focus:border-violet-500 focus:bg-white"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <Filter className="w-4 h-4 text-slate-400 shrink-0" />
                        <label htmlFor="sort-soal" className="text-xs font-semibold text-slate-500 shrink-0">
                          Urutkan:
                        </label>
                        <select
                          id="sort-soal"
                          value={questionSort}
                          onChange={e => setQuestionSort(e.target.value as QuestionSort)}
                          className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-violet-500"
                        >
                          <option value="nomor">Nomor Soal (1 → N)</option>
                          <option value="terendah">Pemahaman Terendah (Tersulit)</option>
                          <option value="tertinggi">Pemahaman Tertinggi (Termudah)</option>
                        </select>
                      </div>
                    </div>

                    {/* Question Breakdown Table */}
                    <div className="border border-slate-200 rounded-2xl overflow-x-auto custom-scrollbar">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="px-4 py-3.5 font-bold whitespace-nowrap">No. Soal</th>
                            <th className="px-4 py-3.5 font-bold">Materi & Ujian</th>
                            <th className="px-3 py-3.5 font-bold text-center whitespace-nowrap">Kunci</th>
                            <th className="px-4 py-3.5 font-bold text-center whitespace-nowrap">Siswa Benar</th>
                            <th className="px-4 py-3.5 font-bold whitespace-nowrap min-w-[180px]">Pemahaman</th>
                            <th className="px-4 py-3.5 font-bold whitespace-nowrap">Distribusi Jawaban</th>
                            {!filterKelas && (
                              <th className="px-4 py-3.5 font-bold whitespace-nowrap">Per Kelas</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {displayedQuestions.map(q => {
                            const qStyle = getLevelStyles(q.category.level);
                            const opsiKeys = Object.keys(q.distribusiOpsi).filter(k => k !== 'kosong');
                            return (
                              <tr key={q.key} className="hover:bg-slate-50/70 transition-colors align-top">
                                <td className="px-4 py-3.5 whitespace-nowrap">
                                  <span className="inline-flex items-center justify-center font-mono font-bold text-xs bg-slate-100 border border-slate-200 text-slate-800 rounded-lg px-2.5 py-1">
                                    No. {q.nomor}
                                  </span>
                                </td>
                                <td className="px-4 py-3.5 min-w-[180px]">
                                  <div className="font-semibold text-slate-800 text-sm">{q.materi}</div>
                                  <div className="text-xs text-slate-400 mt-0.5">
                                    {q.judulUjian} · {q.namaMapel}
                                  </div>
                                </td>
                                <td className="px-3 py-3.5 text-center whitespace-nowrap">
                                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-violet-50 border border-violet-200 text-violet-700 font-mono font-bold text-xs">
                                    {q.kunci}
                                  </span>
                                </td>
                                <td className="px-4 py-3.5 text-center whitespace-nowrap font-mono text-xs font-semibold text-slate-700">
                                  {q.jumlahBenar} / {q.totalSiswa}
                                </td>
                                <td className="px-4 py-3.5 whitespace-nowrap">
                                  <div className="flex items-center justify-between gap-2 mb-1">
                                    <span className="font-mono font-bold text-slate-900">{q.persentase}%</span>
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${qStyle.badge}`}>
                                      {q.category.shortLabel}
                                    </span>
                                  </div>
                                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${qStyle.bar}`}
                                      style={{ width: `${q.persentase}%` }}
                                    />
                                  </div>
                                </td>
                                <td className="px-4 py-3.5 whitespace-nowrap">
                                  <div className="flex flex-wrap gap-1.5">
                                    {opsiKeys.map(opt => {
                                      const count = q.distribusiOpsi[opt] || 0;
                                      const isKey = opt === q.kunci;
                                      return (
                                        <span
                                          key={opt}
                                          className={`font-mono text-[11px] px-2 py-0.5 rounded border ${
                                            isKey
                                              ? 'bg-emerald-50 border-emerald-300 text-emerald-700 font-bold'
                                              : 'bg-slate-50 border-slate-200 text-slate-600'
                                          }`}
                                        >
                                          {opt}:{count}
                                        </span>
                                      );
                                    })}
                                    {(q.distribusiOpsi.kosong || 0) > 0 && (
                                      <span className="font-mono text-[11px] px-2 py-0.5 rounded border bg-slate-100 border-slate-200 text-slate-400">
                                        -:{q.distribusiOpsi.kosong}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                {!filterKelas && (
                                  <td className="px-4 py-3.5">
                                    <div className="flex flex-wrap gap-1.5 max-w-[240px]">
                                      {q.perKelas.map(pk => {
                                        const pkStyle = getLevelStyles(
                                          pk.persentase >= 80
                                            ? 'sangat_paham'
                                            : pk.persentase >= 65
                                              ? 'paham'
                                              : pk.persentase >= 50
                                                ? 'cukup'
                                                : 'remedial'
                                        );
                                        return (
                                          <span
                                            key={pk.idKelas}
                                            className={`text-[10px] font-semibold px-2 py-0.5 rounded font-mono ${pkStyle.badge}`}
                                            title={`${pk.namaKelas}: ${pk.jumlahBenar}/${pk.totalSiswa} siswa benar`}
                                          >
                                            {pk.namaKelas}: {pk.persentase}%
                                          </span>
                                        );
                                      })}
                                    </div>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Material Tagging Modal */}
      <MateriSoalModal
        isOpen={isMateriModalOpen}
        onClose={() => setIsMateriModalOpen(false)}
        ujianList={scopedUjianList}
        kelasList={scopedKelasList}
        cpList={cpList}
        defaultUjianId={filterUjian}
        onSaved={loadReportData}
      />
    </div>
  );
}
