import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { toast } from './ui/Toast';
import { Layers, Plus, Search, Download, Upload, RefreshCw, ShieldAlert, Check, UserCheck, UserX, ChevronDown, ChevronUp, Unlock } from 'lucide-react';
import { motion } from 'motion/react';
import { GenericModal } from './GenericModal';
import { db } from '../lib/firebase';
import { deleteDoc, doc, updateDoc, collection, getDocs, query, where, setDoc, orderBy, limit } from 'firebase/firestore';
import { isCheatingStatus, MAX_VIOLATION_WARNINGS } from '../lib/examSecurity';
import { buildMonitorRows, computeMonitorAttendance, findStudentByAnyId, normalizeId } from '../lib/examMonitoring';
import { isForceFinishedStatus } from '../lib/forceFinish';
import { safeLocalStorageGet, safeLocalStorageSet } from '../lib/browserCompat';
import { JenisSoal, parseAnswerOptions, toggleComplexOption } from '../lib/questionTypes';
import { buildNilaiExportCsv } from '../lib/exportNilai';
import {
  examMatchesAnyClass,
  examMatchesClass,
  formatExamClassNames,
  getExamTargetClasses,
  isExamMultiClass
} from '../lib/examClasses';
import * as XLSX from 'xlsx';

export function GenericView({ menu }: { menu: string }) {
  const { user, settings } = useApp();
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingData, setEditingData] = useState<any>(null);
  const [inlineValues, setInlineValues] = useState<Record<string, Record<string, string>>>({});
  const [realTimeRefresh, setRealTimeRefresh] = useState(() => {
    const saved = safeLocalStorageGet('realtime_refresh_monitor');
    return saved === null ? true : saved === 'true';
  });
  
  const [mapelList, setMapelList] = useState<any[]>([]);
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [siswaList, setSiswaList] = useState<any[]>([]);
  const [ujianList, setUjianList] = useState<any[]>([]);
  const [monitorNilaiList, setMonitorNilaiList] = useState<any[]>([]);
  const [monitorLogs, setMonitorLogs] = useState<any[]>([]);
  const [attendanceView, setAttendanceView] = useState<'none' | 'logged_in' | 'not_logged_in'>('none');
  const [filterMapel, setFilterMapel] = useState<string>('');
  const [filterKelas, setFilterKelas] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  
  const [logDateStart, setLogDateStart] = useState<string>('');
  const [logDateEnd, setLogDateEnd] = useState<string>('');
  const [logNamaFilter, setLogNamaFilter] = useState<string>('');

  const refreshMonitorMeta = async () => {
    try {
      const [nilaiSnap, logsSnap] = await Promise.all([
        getDocs(query(collection(db, 'nilai'), limit(3000))),
        getDocs(query(collection(db, 'log_aktivitas'), orderBy('timestamp', 'desc'), limit(250)))
      ]);
      setMonitorNilaiList(nilaiSnap.docs.map(d => ({ ...d.data(), id: d.id })));
      setMonitorLogs(logsSnap.docs.map(d => ({ ...d.data(), id: d.id })));
    } catch (e) {
      console.error('Failed to load monitor attendance metadata:', e);
    }
  };

  useEffect(() => {
    let active = true;
    setFilterMapel('');
    setFilterKelas('');
    setSearchQuery('');
    setAttendanceView('none');
    if (['data_cp', 'input_cp', 'rekap', 'katrol', 'monitor', 'data_guru', 'data_siswa', 'ujian', 'koreksi'].includes(menu)) {
      const fetchFilters = async () => {
        try {
          const [mapelRes, kelasRes, siswaRes, ujianRes] = await Promise.all([
            api.call('get_mapel'),
            api.call('get_kelas'),
            api.call('get_siswa'),
            api.call('get_ujian'),
          ]);
          if (!active) return;
          const isTeacherRole = user?.role === 'Pengawas' || user?.role === 'Guru';
          let mList = [...(mapelRes.data || [])];
          if (isTeacherRole && user?.mengajar && Array.isArray(user.mengajar)) {
            const allowedMapel = user.mengajar.map((m: any) => normalizeId(m.id_mapel));
            const isAllMapel = allowedMapel.includes('ALL');
            if (!isAllMapel) {
              mList = mList.filter(m => allowedMapel.includes(normalizeId(m.id)));
            }
          }
          setMapelList(mList);
          let kList = [...(kelasRes.data || [])];
          if (isTeacherRole && user?.mengajar && Array.isArray(user.mengajar)) {
            const allowedKelas = user.mengajar.map((m: any) => normalizeId(m.id_kelas));
            const isAllKelas = allowedKelas.includes('ALL');
            if (!isAllKelas) {
              kList = kList.filter(k => allowedKelas.includes(normalizeId(k.id)));
            }
          }
          setKelasList(kList);
          setSiswaList(siswaRes.data || []);
          setUjianList(ujianRes.data || []);
          if (menu === 'monitor' && active) {
            await refreshMonitorMeta();
          }
        } catch (e) {
          console.error("Failed to load filters: ", e);
        }
      };
      fetchFilters();
    }
    return () => {
      active = false;
    };
  }, [menu, user?.role, user?.mengajar]);

  const getColName = () => {
    if (menu === 'data_kelas') return 'kelas';
    if (menu === 'data_mapel') return 'mapel';
    if (menu === 'data_guru') return 'guru';
    if (menu === 'data_siswa') return 'siswa';
    if (menu === 'data_cp' || menu === 'input_cp') return 'capaian_pembelajaran';
    if (menu === 'bank_soal') return 'soal';
    if (menu === 'ujian') return 'ujian';
    if (menu === 'koreksi') return 'nilai';
    if (menu === 'rekap' || menu === 'katrol') return 'nilai';
    if (menu === 'monitor') return 'progres';
    if (menu === 'log_aktivitas') return 'log_aktivitas';
    return '';
  }

  useEffect(() => {
    let endpoint = '';
    if (menu === 'data_kelas') endpoint = 'get_kelas';
    if (menu === 'data_mapel') endpoint = 'get_mapel';
    if (menu === 'data_guru') endpoint = 'get_guru';
    if (menu === 'data_siswa') endpoint = 'get_siswa';
    if (menu === 'data_cp' || menu === 'input_cp') endpoint = 'get_all_cp';
    if (menu === 'bank_soal') endpoint = 'get_bank_soal';
    if (menu === 'ujian') endpoint = 'get_ujian';
    if (menu === 'koreksi') endpoint = 'get_koreksi_list';
    if (menu === 'rekap' || menu === 'katrol') endpoint = 'get_rekap';
    if (menu === 'monitor') endpoint = 'get_progres';
    if (menu === 'log_aktivitas') endpoint = 'get_log_aktivitas';
    
    let cancelled = false;
    let unsub: any = null;
    if (endpoint) {
      setLoading(true);
      if (menu === 'monitor' && !realTimeRefresh) {
        api.call(endpoint, {}).then((r) => {
          if (cancelled) return;
          setData(r.data || []);
          setLoading(false);
        }).catch(() => {
          if (cancelled) return;
          toast('Gagal memuat data dari database', 'error');
          setLoading(false);
        });
      } else {
        api.subscribe(endpoint, {}, (newdata) => {
          if (cancelled) return;
          setData(newdata || []);
          setLoading(false);
        }).then(u => {
          if (cancelled) {
            if (typeof u === 'function') u();
            return;
          }
          unsub = u;
        }).catch(() => {
          if (cancelled) return;
          toast('Gagal memuat data dari database real-time', 'error');
          setLoading(false);
        });
      }
    } else {
      setLoading(false);
      setData([]);
    }
    
    return () => {
      cancelled = true;
      if (typeof unsub === 'function') unsub();
    }
  }, [menu, realTimeRefresh]);

  const title = menu === 'input_cp'
    ? 'Input Tujuan Pembelajaran'
    : menu === 'data_cp'
      ? 'Data TP'
      : menu === 'katrol'
        ? 'Nilai Proses'
        : menu.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
  
  const getMenuSchema = () => {
    if (menu === 'data_kelas') return ['id', 'nama', 'tingkat'];
    if (menu === 'data_mapel') return ['nama', 'kategori'];
    if (menu === 'data_guru') return ['nama', 'username', 'password', 'nip', 'mengajar'];
    if (menu === 'data_siswa') return ['nama', 'username', 'password', 'nis', 'id_kelas'];
    if (menu === 'input_cp') return ['id_mapel', 'id_kelas', 'capaian_pembelajaran'];
    if (menu === 'data_cp') return ['id_mapel', 'id_kelas', 'capaian_pembelajaran', 'deskripsi'];
    if (menu === 'bank_soal') return ['id_ujian', 'pertanyaan', 'opsi_a', 'opsi_b', 'opsi_c', 'opsi_d', 'opsi_e', 'jawaban_benar'];
    if (menu === 'ujian') return ['judul', 'id_mapel', 'id_kelas', 'waktu_mulai', 'durasi_menit', 'min_kumpul', 'jml_soal', 'jml_essay', 'jml_opsi', 'nilai_kkm', 'status', 'file_pdf'];
    if (menu === 'rekap' || menu === 'katrol') return ['id_siswa', 'nilai_asli', 'nilai_harian', 'nilai_tugas', 'nilai_katrol', 'status', 'status_koreksi'];
    if (menu === 'koreksi') return ['id_ujian', 'id_siswa', 'nilai_asli', 'status', 'jawaban_essay', 'status_koreksi'];
    if (menu === 'monitor') return ['id_ujian', 'id_siswa', 'status', 'pelanggaran', 'terjawab'];
    if (menu === 'log_aktivitas') return ['timestamp', 'role', 'nama_user', 'aktivitas'];
    return null;
  };

  let schema = getMenuSchema();
  if (!schema) {
    schema = data.length > 0 ? Object.keys(data[0]).filter(k => typeof data[0][k] !== 'object' && k !== 'id') : [];
  }

  const handleAdd = () => {
    if (schema.length === 0 && data.length === 0) {
       toast('Struktur data belum dikenali', 'warning');
       return;
    }
    setEditingData(null);
    setModalOpen(true);
  };
  
  const parseScoreInput = (val: unknown): number => {
    if (val === '' || val === null || val === undefined) return 0;
    const parsed = parseFloat(String(val));
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const handleProsesKatrol = async (row: any) => {
    try {
      const harian = parseScoreInput(inlineValues[row.id]?.nilai_harian ?? row.nilai_harian);
      const tugas = parseScoreInput(inlineValues[row.id]?.nilai_tugas ?? row.nilai_tugas);
      const isCustomJawabanBenar = settings?.tampilkan_jawaban_benar === true;
      const ujian = parseScoreInput(isCustomJawabanBenar ? (inlineValues[row.id]?.nilai_asli ?? row.nilai_asli) : row.nilai_asli);
      
      const akhir = (harian * 0.4) + (tugas * 0.2) + (ujian * 0.4);
      const nilai_katrol = Number.isFinite(akhir) ? Math.round(akhir) : 0;
      
      const updateData: any = {
        nilai_harian: harian,
        nilai_tugas: tugas,
        nilai_katrol
      };
      if (isCustomJawabanBenar) {
        updateData.nilai_asli = ujian;
      }
      
      await updateDoc(doc(db, 'nilai', row.id), updateData);
      if (user?.role === 'Guru' || user?.role === 'Pengawas') {
        api.call('add_activity_log', {
          id_user: user.id || user.username,
          nama_user: user.nama || user.username,
          role: user.role,
          aktivitas: `Memproses katrol/nilai akhir untuk siswa ID: ${row.id_siswa}`
        }).catch(() => {});
      }
      toast('Nilai akhir berhasil diproses', 'success');
    } catch (err: any) {
      toast('Gagal memproses nilai: ' + err.message, 'error');
    }
  };

  const handleProsesSemua = async () => {
    try {
      if (filteredData.length === 0) return;
      toast('Memproses nilai akhir semua siswa...', 'success');
      
      const promises = filteredData.map(row => {
        const harian = parseScoreInput(inlineValues[row.id]?.nilai_harian ?? row.nilai_harian);
        const tugas = parseScoreInput(inlineValues[row.id]?.nilai_tugas ?? row.nilai_tugas);
        const isCustomJawabanBenar = settings?.tampilkan_jawaban_benar === true;
        const ujian = parseScoreInput(isCustomJawabanBenar ? (inlineValues[row.id]?.nilai_asli ?? row.nilai_asli) : row.nilai_asli);
        
        const akhir = (harian * 0.4) + (tugas * 0.2) + (ujian * 0.4);
        const nilai_katrol = Number.isFinite(akhir) ? Math.round(akhir) : 0;
        
        const updateData: any = {
          nilai_harian: harian,
          nilai_tugas: tugas,
          nilai_katrol
        };
        if (isCustomJawabanBenar) {
          updateData.nilai_asli = ujian;
        }
        
        return updateDoc(doc(db, 'nilai', row.id), updateData);
      });

      await Promise.all(promises);
      if (user?.role === 'Guru' || user?.role === 'Pengawas') {
        api.call('add_activity_log', {
          id_user: user.id || user.username,
          nama_user: user.nama || user.username,
          role: user.role,
          aktivitas: `Memproses massal katrol/nilai akhir untuk ${filteredData.length} siswa`
        }).catch(() => {});
      }
      toast('Berhasil memproses semua nilai akhir', 'success');
    } catch (err: any) {
      toast('Gagal memproses nilai: ' + err.message, 'error');
    }
  };

  const handleEdit = (row: any) => {
    setEditingData(row);
    setModalOpen(true);
  };
  
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [kunciModalUjian, setKunciModalUjian] = useState<any>(null);
  const [tempKunci, setTempKunci] = useState<Record<number, string>>({});
  const [tempBobot, setTempBobot] = useState<Record<number, number>>({});
  const [tempJenis, setTempJenis] = useState<Record<number, JenisSoal>>({});
  const [selectedKelasId, setSelectedKelasId] = useState<string>('');
  const [tempKunciKelas, setTempKunciKelas] = useState<Record<string, Record<number, string>>>({});
  const [tempBobotKelas, setTempBobotKelas] = useState<Record<string, Record<number, number>>>({});
  const [tempJenisKelas, setTempJenisKelas] = useState<Record<string, Record<number, JenisSoal>>>({});

  const hasPerClassKunciMode = (u: any) => {
    if (!u || !isExamMultiClass(u.id_kelas)) return false;
    if (u.id_kelas === 'ALL') return true;
    const hasPerClassLinks = Boolean(
      u.link_soal_kelas && Object.values(u.link_soal_kelas).some((val: any) => Boolean(val))
    );
    const hasPerClassKeys = Boolean(
      u.kunci_jawaban_kelas && Object.keys(u.kunci_jawaban_kelas).length > 0
    );
    return hasPerClassLinks || hasPerClassKeys;
  };

  const getEligibleKunciClasses = (u: any) => {
    const targetClasses = getExamTargetClasses(u?.id_kelas, kelasList);
    return targetClasses.filter(
      (kls) => Boolean(u?.link_soal_kelas?.[kls.id]) || Boolean(u?.kunci_jawaban_kelas?.[kls.id])
    );
  };

  const handleEditKunci = (row: any) => {
    setKunciModalUjian(row);
    setTempKunci(row.kunci_jawaban || {});
    setTempBobot(row.bobot_jawaban || {});
    setTempJenis(row.jenis_soal || {});
    
    if (hasPerClassKunciMode(row)) {
      const eligible = getEligibleKunciClasses(row).map((kls) => kls.id);
      setSelectedKelasId(eligible[0] || '');
      setTempKunciKelas(row.kunci_jawaban_kelas || {});
      setTempBobotKelas(row.bobot_jawaban_kelas || {});
      setTempJenisKelas(row.jenis_soal_kelas || {});
    } else {
      setSelectedKelasId('');
      setTempKunciKelas({});
      setTempBobotKelas({});
      setTempJenisKelas({});
    }
  };

  const getActiveKunci = (num: number) => {
    if (hasPerClassKunciMode(kunciModalUjian)) {
      if (!selectedKelasId) return '';
      return tempKunciKelas[selectedKelasId]?.[num] || '';
    }
    return tempKunci[num] || '';
  };

  const setActiveKunci = (num: number, val: string) => {
    if (hasPerClassKunciMode(kunciModalUjian)) {
      if (!selectedKelasId) return;
      setTempKunciKelas(prev => ({
        ...prev,
        [selectedKelasId]: {
          ...(prev[selectedKelasId] || {}),
          [num]: val
        }
      }));
    } else {
      setTempKunci(prev => ({ ...prev, [num]: val }));
    }
  };

  const getActiveJenis = (num: number): JenisSoal => {
    const rawJenis =
      hasPerClassKunciMode(kunciModalUjian)
        ? selectedKelasId
          ? tempJenisKelas[selectedKelasId]?.[num]
          : undefined
        : tempJenis[num];
    if (rawJenis === 'PG' || rawJenis === 'PG_KOMPLEKS') return rawJenis;
    // Infer PG_KOMPLEKS if existing key already has >1 option
    if (parseAnswerOptions(getActiveKunci(num)).length > 1) return 'PG_KOMPLEKS';
    return 'PG';
  };

  const setActiveJenis = (num: number, jenis: JenisSoal) => {
    if (hasPerClassKunciMode(kunciModalUjian)) {
      if (!selectedKelasId) return;
      setTempJenisKelas(prev => ({
        ...prev,
        [selectedKelasId]: {
          ...(prev[selectedKelasId] || {}),
          [num]: jenis
        }
      }));
    } else {
      setTempJenis(prev => ({ ...prev, [num]: jenis }));
    }

    // When switching from PG Kompleks back to single PG, keep only the first selected option
    if (jenis === 'PG') {
      const currentOpts = parseAnswerOptions(getActiveKunci(num));
      if (currentOpts.length > 1) {
        setActiveKunci(num, currentOpts[0]);
      }
    }
  };

  const toggleActiveComplexKunci = (num: number, opt: string) => {
    const nextVal = toggleComplexOption(getActiveKunci(num), opt);
    setActiveKunci(num, nextVal);
  };

  const setActiveSingleKunci = (num: number, opt: string) => {
    const current = getActiveKunci(num);
    setActiveKunci(num, current === opt ? '' : opt);
  };

  const getActiveBobot = (num: number) => {
    if (hasPerClassKunciMode(kunciModalUjian)) {
      if (!selectedKelasId) return '';
      return tempBobotKelas[selectedKelasId]?.[num]?.toString() || '';
    }
    return tempBobot[num]?.toString() || '';
  };

  const setActiveBobot = (num: number, val: string) => {
    const parsed = Number(val);
    if (hasPerClassKunciMode(kunciModalUjian)) {
      if (!selectedKelasId) return;
      setTempBobotKelas(prev => {
        const classBobot = { ...(prev[selectedKelasId] || {}) };
        if (val === '' || !Number.isFinite(parsed) || parsed <= 0) {
          delete classBobot[num];
        } else {
          classBobot[num] = parsed;
        }
        return {
          ...prev,
          [selectedKelasId]: classBobot
        };
      });
    } else {
      setTempBobot(prev => {
        const updated = { ...prev };
        if (val === '' || !Number.isFinite(parsed) || parsed <= 0) {
          delete updated[num];
        } else {
          updated[num] = parsed;
        }
        return updated;
      });
    }
  };

  const handleSaveKunci = async () => {
    if (!kunciModalUjian) return;
    try {
      const ref = doc(db, 'ujian', kunciModalUjian.id);
      const updates: any = {};
      
      if (hasPerClassKunciMode(kunciModalUjian)) {
        updates.kunci_jawaban_kelas = tempKunciKelas;
        updates.bobot_jawaban_kelas = tempBobotKelas;
        updates.jenis_soal_kelas = tempJenisKelas;
      } else {
        updates.kunci_jawaban = tempKunci;
        updates.bobot_jawaban = tempBobot;
        updates.jenis_soal = tempJenis;
      }
      
      await updateDoc(ref, updates);
      api.invalidateCache('ujian');
      toast('Kunci jawaban, jenis soal & bobot berhasil disimpan', 'success');
      setKunciModalUjian(null);
    } catch(err: any) {
      toast('Gagal menyimpan kunci: ' + err.message, 'error');
    }
  };

  const handleDelete = async (row: any) => {
    setDeleteTarget(row);
  };

  const confirmDelete = async () => {
    if(!deleteTarget) return;
    try {
      if (deleteTarget.type === 'kosongkan_data') {
         for (const row of filteredData) {
            await deleteDoc(doc(db, getColName(), row.id));
         }
         api.invalidateCache(getColName());
         toast('Semua data berhasil dikosongkan', 'success');
      } else if (deleteTarget.type === 'reset_semua') {
         for (const row of filteredData) {
             if (row.id && !String(row.id).startsWith('nilai_')) {
               await deleteDoc(doc(db, 'progres', row.id));
             }
             const pqs = await getDocs(query(collection(db, 'progres'), where('id_siswa', '==', normalizeId(row.id_siswa)), where('id_ujian', '==', normalizeId(row.id_ujian))));
             for (const d of pqs.docs) {
                 await deleteDoc(doc(db, 'progres', d.id));
             }
             const qs = await getDocs(query(collection(db, 'nilai'), where('id_siswa', '==', normalizeId(row.id_siswa)), where('id_ujian', '==', normalizeId(row.id_ujian))));
             for (const d of qs.docs) {
                 await deleteDoc(doc(db, 'nilai', d.id));
             }
         }
         api.invalidateCache('progres');
         api.invalidateCache('nilai');
         await refreshMonitorMeta();
         toast('Semua peserta berhasil direset', 'success');
      } else if (deleteTarget.type === 'selesai_paksa') {
         const matchedStudent = findStudentByAnyId(siswaList, deleteTarget.id_siswa);
         const res = await api.call('force_submit_peserta', {
           id_ujian: deleteTarget.id_ujian,
           id_siswa: deleteTarget.id_siswa,
           id_kelas: deleteTarget.id_kelas || matchedStudent?.id_kelas || ''
         });
         if (!res.success) throw new Error(res.message);
           if (user) {
             const ujianTitle = ujianList.find(u => normalizeId(u.id) === normalizeId(deleteTarget.id_ujian))?.judul || deleteTarget.id_ujian;
             api.call('add_activity_log', {
               id_user: user.id || user.username,
               nama_user: user.nama || user.username,
               role: user.role,
               aktivitas: `Menyelesaikan paksa ujian "${ujianTitle}" peserta ${matchedStudent?.nama || deleteTarget.id_siswa} (Dipaksa Selesai)`
             }).catch(() => {});
           }
            api.invalidateCache('progres');
            api.invalidateCache('nilai');
            await refreshMonitorMeta();
            if (!realTimeRefresh) {
              const fresh = await api.call('get_progres', {});
              setData(fresh.data || []);
            }
            toast('Ujian peserta berhasil dipaksa selesai. Jawaban tersimpan telah dikirim ke Nilai Akhir.', 'success');
         } else if (deleteTarget.type === 'buka_akses') {
            const matchedStudent = findStudentByAnyId(siswaList, deleteTarget.id_siswa);
            const res = await api.call('buka_akses_ujian', {
              id_ujian: deleteTarget.id_ujian,
              id_siswa: deleteTarget.id_siswa
            });
            if (!res.success) throw new Error(res.message);
            if (user) {
              const ujianTitle = ujianList.find(u => normalizeId(u.id) === normalizeId(deleteTarget.id_ujian))?.judul || deleteTarget.id_ujian;
              api.call('add_activity_log', {
                id_user: user.id || user.username,
                nama_user: user.nama || user.username,
                role: user.role,
                aktivitas: `Membuka kembali akses ujian "${ujianTitle}" peserta ${matchedStudent?.nama || deleteTarget.id_siswa} (seluruh jawaban tersimpan tetap dipertahankan)`
              }).catch(() => {});
            }
          api.invalidateCache('progres');
          api.invalidateCache('nilai');
          await refreshMonitorMeta();
          if (!realTimeRefresh) {
            const fresh = await api.call('get_progres', {});
            setData(fresh.data || []);
          }
          const savedCount = Number(res.data?.terjawab) || 0;
          toast(
            savedCount > 0
              ? `Akses ujian berhasil dibuka kembali! ${savedCount} jawaban sebelumnya tetap tersimpan.`
              : 'Akses ujian berhasil dibuka kembali! Siswa dapat melanjutkan pengerjaan.',
            'success'
          );
       } else if (menu === 'monitor') {
         if (deleteTarget.id && !String(deleteTarget.id).startsWith('nilai_')) {
           await deleteDoc(doc(db, 'progres', deleteTarget.id));
         }
         const pqs = await getDocs(query(collection(db, 'progres'), where('id_siswa', '==', normalizeId(deleteTarget.id_siswa)), where('id_ujian', '==', normalizeId(deleteTarget.id_ujian))));
         for (const d of pqs.docs) {
             await deleteDoc(doc(db, 'progres', d.id));
         }
         const qs = await getDocs(query(collection(db, 'nilai'), where('id_siswa', '==', normalizeId(deleteTarget.id_siswa)), where('id_ujian', '==', normalizeId(deleteTarget.id_ujian))));
         for (const d of qs.docs) {
             await deleteDoc(doc(db, 'nilai', d.id));
         }
         api.invalidateCache('progres');
         api.invalidateCache('nilai');
         await refreshMonitorMeta();
         toast('Siswa berhasil direset dan dapat mengerjakan ulang ujian', 'success');
      } else {
         await deleteDoc(doc(db, getColName(), deleteTarget.id));
         api.invalidateCache(getColName());
         toast('Data terhapus', 'success');
      }
    } catch (e: any) {
      toast('Gagal memproses: ' + e.message, 'error');
    }
    setDeleteTarget(null);
  };

  const handleDownloadTemplate = () => {
    let csvContent = "";
    if (menu === 'data_guru') {
      csvContent = "nama,username,password,nip,mengajar\nBudi Santoso,budis,123456,19800101,B.Indo:10A;Matematika:10B\nJohn Doe,johndoe,123456,19800102,Fisika:10A";
    } else if (menu === 'data_siswa') {
      csvContent = "nama,username,password,nis,id_kelas\nSiswa Ahmad,ahmad,123456,1001,X MIPA 1";
    }
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `template_${menu}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleUploadClick = () => {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.csv,.xlsx,.xls';
    fileInput.onchange = (e: any) => {
      const file = e.target?.files?.[0];
      if (!file) return;
      toast(`Mengimpor data dari ${file.name}...`, 'success');
      try {
        const reader = new FileReader();
        reader.onerror = () => {
          toast('Gagal membaca file yang dipilih.', 'error');
        };
        reader.onload = async (evt) => {
          try {
            const arrayBuffer = evt.target?.result as ArrayBuffer;
            if (!arrayBuffer) throw new Error('File kosong atau tidak terbaca');
            const dataBuffer = new Uint8Array(arrayBuffer);
            const wb = XLSX.read(dataBuffer, { type: 'array' });
            const wsname = wb.SheetNames[0];
            if (!wsname || !wb.Sheets[wsname]) {
              throw new Error('Sheet tidak ditemukan di dalam file');
            }
            const ws = wb.Sheets[wsname];
            const jsonData = XLSX.utils.sheet_to_json(ws);

            let count = 0;
            const colName = getColName();

            for (const rawRow of jsonData as any[]) {
              const row: any = {};
              for (const key in rawRow) {
                row[key.trim().toLowerCase()] = rawRow[key];
              }

              const id = Math.random().toString(36).substr(2, 9);
              const toSave: any = { id };

              if (menu === 'data_guru') {
                toSave.nama = String(row.nama ?? '').trim();
                toSave.username = String(row.username ?? '').trim();
                toSave.password = String(row.password ?? '123456').trim();
                toSave.nip = String(row.nip ?? '').trim();

                const mengajarStr = String(row.mengajar ?? '').trim();
                const mengajarArr: any[] = [];
                if (mengajarStr && mengajarStr !== '') {
                  const pairs = mengajarStr.split(';');
                  for (const p of pairs) {
                    const parts = p.split(':');
                    if (parts.length >= 2) {
                      mengajarArr.push({ id_mapel: parts[0].trim(), id_kelas: parts[1].trim() });
                    }
                  }
                }
                toSave.mengajar = mengajarArr;
              } else if (menu === 'data_siswa') {
                toSave.nama = String(row.nama ?? '').trim();
                toSave.username = String(row.username ?? '').trim();
                toSave.password = String(row.password ?? '123456').trim();
                toSave.nis = String(row.nis ?? '').trim();
                toSave.id_kelas = String(row.id_kelas ?? row['id kelas'] ?? row.kelas ?? '').trim();
              }

              if (toSave.nama && toSave.username) {
                await setDoc(doc(db, colName, id), toSave);
                count++;
              }
            }

            api.invalidateCache(colName);
            toast(`Berhasil mengimpor ${count} data ${title}.`, 'success');
          } catch (err: any) {
            toast('Gagal mengimpor file: ' + (err?.message || 'Format file tidak valid'), 'error');
          }
        };
        reader.readAsArrayBuffer(file);
      } catch (err: any) {
        toast('Gagal mengimpor file: ' + (err?.message || 'Error'), 'error');
      }
    };
    fileInput.click();
  };

  const sourceRows = menu === 'monitor'
    ? buildMonitorRows({ progresList: data, nilaiList: monitorNilaiList, ujianList })
    : data;

  const isTeacherUser = user?.role === 'Pengawas' || user?.role === 'Guru';

  const teacherAllowedKelas =
    isTeacherUser && user.mengajar && Array.isArray(user.mengajar)
      ? (() => {
          const list = user.mengajar.map((m: any) => normalizeId(m.id_kelas));
          return list.includes('ALL') ? null : list;
        })()
      : null;

  const teacherAllowedMapel =
    isTeacherUser && user.mengajar && Array.isArray(user.mengajar)
      ? (() => {
          const list = user.mengajar.map((m: any) => normalizeId(m.id_mapel));
          return list.includes('ALL') ? null : list;
        })()
      : null;

  const filteredData = sourceRows.filter((row: any) => {
    if (teacherAllowedKelas) {
      if (['rekap', 'katrol', 'monitor', 'koreksi'].includes(menu)) {
        const siswa = findStudentByAnyId(siswaList, row.id_siswa);
        if (!siswa || !teacherAllowedKelas.includes(normalizeId(siswa.id_kelas))) return false;
      } else if (row.id_kelas && !examMatchesAnyClass(row.id_kelas, teacherAllowedKelas)) {
        return false;
      }
    }

    if (teacherAllowedMapel) {
      if (['rekap', 'katrol', 'monitor', 'koreksi'].includes(menu)) {
        const ujian = ujianList.find(u => normalizeId(u.id) === normalizeId(row.id_ujian));
        if (!ujian || !teacherAllowedMapel.includes(normalizeId(ujian.id_mapel))) return false;
      } else if (row.id_mapel && !teacherAllowedMapel.includes(normalizeId(row.id_mapel))) {
        return false;
      }
    }

    if ((menu === 'data_cp' || menu === 'input_cp') && filterMapel && normalizeId(row.id_mapel) !== normalizeId(filterMapel)) return false;
    if ((menu === 'data_cp' || menu === 'input_cp') && filterKelas && normalizeId(row.id_kelas) !== normalizeId(filterKelas)) return false;
    
    if (['rekap', 'katrol', 'monitor', 'koreksi'].includes(menu)) {
      if (filterKelas) {
        const siswa = findStudentByAnyId(siswaList, row.id_siswa);
        if (!siswa || normalizeId(siswa.id_kelas) !== normalizeId(filterKelas)) return false;
      }
      if (filterMapel) {
        const ujian = ujianList.find(u => normalizeId(u.id) === normalizeId(row.id_ujian));
        if (!ujian || normalizeId(ujian.id_mapel) !== normalizeId(filterMapel)) return false;
      }
    }

    if (menu === 'ujian') {
      if (filterMapel && normalizeId(row.id_mapel) !== normalizeId(filterMapel) && normalizeId(row.id_mapel) !== 'ALL') return false;
      if (filterKelas && !examMatchesClass(row.id_kelas, filterKelas)) return false;
    }

    if (menu === 'data_siswa') {
      if (filterKelas && normalizeId(row.id_kelas) !== normalizeId(filterKelas)) return false;
    }

    if (menu === 'log_aktivitas') {
      if (logNamaFilter && !String(row.nama_user || '').toLowerCase().includes(logNamaFilter.toLowerCase())) {
        return false;
      }
      if (logDateStart || logDateEnd) {
        if (!row.timestamp) return false;
        const rowDate = new Date(row.timestamp);
        rowDate.setHours(0, 0, 0, 0);
        
        if (logDateStart) {
          const start = new Date(logDateStart);
          start.setHours(0, 0, 0, 0);
          if (rowDate < start) return false;
        }
        if (logDateEnd) {
          const end = new Date(logDateEnd);
          end.setHours(0, 0, 0, 0);
          if (rowDate > end) return false;
        }
      }
    }

    if (searchQuery) {
      const qLower = searchQuery.toLowerCase();
      const siswa = findStudentByAnyId(siswaList, row.id_siswa);
      const ujian = ujianList.find(u => normalizeId(u.id) === normalizeId(row.id_ujian));
      const searchableStr = [
        ...Object.values(row),
        siswa?.nama || '',
        siswa?.username || '',
        ujian?.judul || ''
      ].join(' ').toLowerCase();
      if (!searchableStr.includes(qLower)) return false;
    }
    return true;
  });

  const monitorAttendance = menu === 'monitor'
    ? computeMonitorAttendance({
        siswaList,
        ujianList,
        progresRows: sourceRows,
        logs: monitorLogs,
        filterKelas,
        filterMapel,
        allowedKelas: teacherAllowedKelas,
        allowedMapel: teacherAllowedMapel
      })
    : { sudahLoginBelumMulai: [], belumLogin: [] };

  const handleExportData = () => {
    let csvContent = '';
    if (menu === 'rekap' || menu === 'katrol') {
      csvContent = buildNilaiExportCsv({
        rows: filteredData,
        siswaList,
        kelasList,
        ujianList,
        mapelList,
      });
    } else {
      csvContent = schema.join(',') + '\n';
      filteredData.forEach(row => {
        csvContent += schema.map(c => `"${String(row[c] ?? '').replace(/"/g, '""')}"`).join(',') + '\n';
      });
    }

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `export_${menu}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getColumnLabel = (c: string) => {
    if (c === 'nilai_katrol') return 'NILAI AKHIR';
    if (c === 'nilai_kkm') return 'NILAI KKTP';
    if (c === 'capaian_pembelajaran' && (menu === 'input_cp' || menu === 'data_cp')) return 'TUJUAN PEMBELAJARAN';
    if (c === 'id_kelas') return 'KELAS';
    if (c === 'id_mapel') return 'MATA PELAJARAN';
    if (c === 'id_siswa') return 'SISWA';
    if (c === 'id_ujian') return 'UJIAN';
    return c.replace(/_/g, ' ').toUpperCase();
  };

  const getPrimaryFieldKey = (): string | null => {
    if (schema.includes('nama')) return 'nama';
    if (schema.includes('id_siswa')) return 'id_siswa';
    if (schema.includes('judul')) return 'judul';
    if (schema.includes('nama_user')) return 'nama_user';
    if (schema.includes('capaian_pembelajaran')) return 'capaian_pembelajaran';
    return schema[0] || null;
  };

  const getPrimaryDisplayText = (row: any, key: string | null): string => {
    if (!key) return row.id || '-';
    if (key === 'id_siswa') return findStudentByAnyId(siswaList, row[key])?.nama || String(row[key] ?? '-');
    if (key === 'id_ujian') return ujianList.find(u => normalizeId(u.id) === normalizeId(row[key]))?.judul || String(row[key] ?? '-');
    if (key === 'id_kelas') return formatExamClassNames(row[key], kelasList);
    if (key === 'id_mapel') return normalizeId(row[key]) === 'ALL' ? 'Semua Mapel' : (mapelList.find(m => normalizeId(m.id) === normalizeId(row[key]))?.nama || String(row[key] ?? '-'));
    return String(row[key] ?? '-');
  };

  const renderFieldContent = (row: any, c: string, rowIsCheating: boolean, isMobile = false) => {
    if (c === 'nilai_harian' || c === 'nilai_tugas') {
      return (user?.role === 'Guru' || user?.role === 'Pengawas') ? (
        <input 
          type="number"
          className={`bg-white border border-slate-200 text-slate-700 ${isMobile ? 'w-full h-10 px-3 text-sm font-semibold' : 'w-20 px-2 py-1.5 text-sm'} rounded-lg outline-none focus:border-violet-500 transition-colors`}
          placeholder="0"
          value={inlineValues[row.id]?.[c] ?? row[c] ?? ''}
          onChange={(e) => {
            setInlineValues(prev => ({
              ...prev,
              [row.id]: {
                ...(prev[row.id] || {}),
                [c]: e.target.value
              }
            }));
          }}
        />
      ) : (
        <span className="font-medium text-slate-700">{row[c] ?? 0}</span>
      );
    }

    if (c === 'mengajar') {
      return (
        <div className="flex flex-col gap-1.5 my-0.5">
          {Array.isArray(row[c]) && row[c].length > 0 ? row[c].map((m: any, idx: number) => {
            const kelasName = normalizeId(m.id_kelas) === 'ALL' ? 'Semua Kelas' : (kelasList.find(k => normalizeId(k.id) === normalizeId(m.id_kelas))?.nama || m.id_kelas);
            const mapelName = normalizeId(m.id_mapel) === 'ALL' ? 'Semua Mapel' : (mapelList.find(mpl => normalizeId(mpl.id) === normalizeId(m.id_mapel))?.nama || m.id_mapel);
            return (
              <div key={idx} className={`bg-slate-100 text-slate-600 px-2.5 py-1 rounded-lg text-[11px] uppercase font-semibold tracking-wider flex items-center justify-between gap-2 ${isMobile ? 'w-full' : 'min-w-[max-content]'}`}>
                <span className="truncate max-w-[120px] text-violet-600 font-bold" title={kelasName}>{kelasName}</span>
                <span className="truncate max-w-[170px] text-right" title={mapelName}>{mapelName}</span>
              </div>
            );
          }) : <span className="text-slate-400 italic font-medium text-xs">Belum diatur</span>}
        </div>
      );
    }

    if (c === 'pelanggaran') {
      const count = Number(row.pelanggaran) || 0;
      const alasan = row.alasan_pelanggaran ? String(row.alasan_pelanggaran) : '';
      return (
        <div className="flex flex-col gap-1">
          <span
            className={`inline-flex items-center gap-1.5 w-fit px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border font-mono ${
              rowIsCheating
                ? 'bg-rose-100 text-rose-700 border-rose-300'
                : count > 0
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            {rowIsCheating
              ? `${count}x Pelanggaran (Melebihi Batas)`
              : count > 0
                ? `${count} / ${MAX_VIOLATION_WARNINGS} Peringatan`
                : `0 / ${MAX_VIOLATION_WARNINGS} Aman`}
          </span>
          {alasan && (
            <span className={`text-[11px] text-slate-500 ${isMobile ? 'leading-snug' : 'truncate max-w-[220px]'}`} title={alasan}>
              {alasan}
            </span>
          )}
        </div>
      );
    }

    if (c === 'status' || c.includes('status')) {
      const valLower = String(row[c] || '').toLowerCase();
      const isRowStatusCheating = c === 'status' && rowIsCheating;
      const isRowForceFinished = c === 'status' && !isRowStatusCheating && isForceFinishedStatus(row);
      const labelText = isRowStatusCheating
        ? 'Terindikasi Curang'
        : isRowForceFinished
          ? 'Dipaksa Selesai'
          : String(row[c] ?? '-');
      return (
        <span 
          onClick={async () => {
            if (menu === 'ujian' && c === 'status') {
              try {
                const newStatus = valLower === 'aktif' ? 'Non-Aktif' : 'Aktif';
                const ref = doc(db, getColName(), row.id);
                await updateDoc(ref, { status: newStatus });
                api.invalidateCache(getColName());
                if (user) {
                  api.call('add_activity_log', {
                    id_user: user.id || user.username,
                    nama_user: user.nama || user.username,
                    role: user.role,
                    aktivitas: `Mengubah status ujian ${row.judul || row.id} menjadi ${newStatus}`
                  }).catch(() => {});
                }
                toast(`Status diubah menjadi ${newStatus}`, 'success');
              } catch (err: any) {
                toast('Gagal mengubah status: ' + err.message, 'error');
              }
            }
          }}
          title={isRowStatusCheating && row.alasan_pelanggaran ? String(row.alasan_pelanggaran) : undefined}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${menu === 'ujian' && c === 'status' ? 'cursor-pointer hover:opacity-80 transition-opacity' : ''} ${
            isRowStatusCheating
              ? 'bg-rose-100 text-rose-700 border border-rose-300'
              : isRowForceFinished
                ? 'bg-orange-100 text-orange-700 border border-orange-300'
                : valLower === 'aktif' || valLower === 'selesai' || valLower === 'sudah dikoreksi'
                  ? 'bg-green-500/10 text-green-600 border border-green-500/20'
                  : valLower.includes('mengerjakan')
                    ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                    : 'bg-slate-100 text-slate-500 border border-slate-200'
          }`}>
          {isRowStatusCheating && <ShieldAlert className="w-3.5 h-3.5 shrink-0" />}
          {labelText}
        </span>
      );
    }

    if (c === 'terjawab' && row.total_soal) {
      return (
        <div className={`flex flex-col gap-1.5 ${isMobile ? 'w-full' : 'w-32'}`}>
          <div className="flex justify-between text-[11px] font-bold text-slate-600 font-mono">
            <span>{row.terjawab} terjawab</span>
            <span>/ {row.total_soal} soal</span>
          </div>
          <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
            <div className="bg-violet-500 h-2 rounded-full smooth-transition" style={{ width: `${Math.min(100, (Number(row.terjawab) / Number(row.total_soal)) * 100)}%` }}></div>
          </div>
        </div>
      );
    }

    if (c === 'id_kelas') {
      const formattedKelas = formatExamClassNames(row[c], kelasList);
      return (
        <span
          title={formattedKelas}
          className={`${isMobile ? 'break-words' : 'truncate max-w-[200px] inline-block align-bottom'} font-medium text-slate-700`}
        >
          {formattedKelas}
        </span>
      );
    }

    if (c === 'id_mapel') {
      return (
        <span className={`${isMobile ? 'break-words' : 'truncate max-w-[200px] inline-block align-bottom'} font-medium text-slate-700`}>
          {normalizeId(row[c]) === 'ALL' ? 'Semua Mapel' : (mapelList.find(m => normalizeId(m.id) === normalizeId(row[c]))?.nama || row[c])}
        </span>
      );
    }

    if (c === 'id_siswa') {
      return (
        <span className={`${isMobile ? 'break-words' : 'truncate max-w-[200px] inline-block align-bottom'} font-medium text-slate-700`}>
          {findStudentByAnyId(siswaList, row[c])?.nama || row[c]}
        </span>
      );
    }

    if (c === 'id_ujian') {
      return (
        <span className={`${isMobile ? 'break-words' : 'truncate max-w-[200px] inline-block align-bottom'} font-medium text-slate-700`}>
          {ujianList.find(u => normalizeId(u.id) === normalizeId(row[c]))?.judul || row[c]}
        </span>
      );
    }

    if (c === 'nilai_asli') {
      if (settings?.tampilkan_jawaban_benar === true && (user?.role === 'Guru' || user?.role === 'Pengawas' || user?.role === 'Admin')) {
        const ujk = ujianList.find(u => normalizeId(u.id) === normalizeId(row.id_ujian));
        const totalPG = ujk ? Number(ujk.jml_soal) || 0 : 0;
        let displayBenar = row.benar_pg;
        if (displayBenar === undefined || displayBenar === null) {
          if (row.nilai_pg !== undefined && totalPG > 0) {
            displayBenar = Math.round((Number(row.nilai_pg) / 100) * totalPG);
          } else {
            displayBenar = 0;
          }
        }
        return (
          <div className="flex flex-col gap-1.5 items-start">
            <span className="text-xs font-bold px-2 py-1 bg-emerald-50 text-emerald-700 rounded border border-emerald-100 flex items-center gap-1 font-mono">
              {displayBenar} / {totalPG || '—'} BENAR
            </span>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Nilai:</span>
              <input 
                type="number"
                min="0"
                max="100"
                className={`bg-white border border-slate-200 text-slate-700 ${isMobile ? 'w-24 h-9 px-2.5 text-sm' : 'w-16 px-2 py-1 text-xs'} rounded-lg outline-none focus:border-violet-500 transition-colors font-bold font-mono`}
                placeholder="0"
                value={inlineValues[row.id]?.nilai_asli ?? row.nilai_asli ?? ''}
                onChange={(e) => {
                  setInlineValues(prev => ({
                    ...prev,
                    [row.id]: {
                      ...(prev[row.id] || {}),
                      nilai_asli: e.target.value
                    }
                  }));
                }}
              />
            </div>
          </div>
        );
      }

      const ujk = ujianList.find(u => normalizeId(u.id) === normalizeId(row.id_ujian));
      const hasScore = row[c] !== undefined && row[c] !== null && row[c] !== '';
      const hasKkm = ujk && ujk.nilai_kkm !== undefined && ujk.nilai_kkm !== null && ujk.nilai_kkm !== '';
      const isPass = hasKkm && Number(row[c]) >= Number(ujk.nilai_kkm);
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`font-bold ${hasScore ? 'px-2 py-0.5 bg-slate-100 rounded text-slate-800 font-mono' : 'text-slate-400 italic'}`}>
            {hasScore ? row[c] : 'Belum Ada'}
          </span>
          {hasKkm && (
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${!hasScore ? 'bg-slate-100 text-slate-500' : isPass ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
              KKTP: {ujk.nilai_kkm} {hasScore ? (isPass ? '(Lulus)' : '(Remedial)') : ''}
            </span>
          )}
        </div>
      );
    }

    if (c === 'nilai_katrol') {
      const ujk = ujianList.find(u => normalizeId(u.id) === normalizeId(row.id_ujian));
      const hasScore = row[c] !== undefined && row[c] !== null && row[c] !== '';
      const hasKkm = ujk && ujk.nilai_kkm !== undefined && ujk.nilai_kkm !== null && ujk.nilai_kkm !== '';
      const isPass = hasKkm && Number(row[c]) >= Number(ujk.nilai_kkm);
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`font-bold ${hasScore ? 'px-2 py-0.5 bg-violet-50 border border-violet-200 rounded text-violet-800 font-mono' : 'text-slate-400 italic'}`}>
            {hasScore ? row[c] : 'Belum Ada'}
          </span>
          {hasKkm && (
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${!hasScore ? 'bg-slate-100 text-slate-500' : isPass ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
              KKTP: {ujk.nilai_kkm} {hasScore ? (isPass ? '(Lulus)' : '(Remedial)') : ''}
            </span>
          )}
        </div>
      );
    }

    if (c === 'timestamp' && typeof row[c] === 'number') {
      return (
        <span className={`${isMobile ? '' : 'truncate max-w-[200px] inline-block align-bottom'} font-medium text-slate-700`}>
          {new Date(row[c]).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
        </span>
      );
    }

    const rawText = row[c] !== undefined && row[c] !== null && row[c] !== '' ? String(row[c]) : '-';
    if (isMobile) {
      return <span className="text-slate-700 break-words leading-snug">{rawText}</span>;
    }
    return (
      <span className="truncate max-w-[250px] inline-block align-bottom text-ellipsis overflow-hidden">
        {rawText.length > 60 ? rawText.substring(0, 60) + '...' : rawText}
      </span>
    );
  };

  const renderActionButtons = (row: any, rowIsCheating: boolean, isMobile = false) => {
    const mobileBtnBase = isMobile ? 'min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5' : '';
    return (
      <div className={isMobile ? 'flex flex-wrap items-center gap-2 w-full' : 'inline-flex items-center justify-end gap-2'}>
        {menu === 'ujian' && (
          <button
            type="button"
            onClick={() => handleEditKunci(row)}
            className={isMobile
              ? `${mobileBtnBase} flex-1 bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100`
              : 'text-emerald-600 hover:text-emerald-500 text-xs font-medium mr-1 btn-touch'}
          >
            Set Kunci
          </button>
        )}

        {(menu === 'rekap' || menu === 'katrol') ? (
          (user?.role === 'Guru' || user?.role === 'Pengawas') ? (
            <button
              type="button"
              onClick={() => handleProsesKatrol(row)}
              className={isMobile
                ? `${mobileBtnBase} flex-1 bg-violet-600 text-white hover:bg-violet-700 shadow-xs`
                : 'text-violet-600 bg-violet-50 hover:bg-violet-100 px-3 py-1.5 rounded-lg text-xs font-semibold btn-touch transition-colors'}
            >
              Proses
            </button>
          ) : null
        ) : menu === 'monitor' ? null : (
          <button
            type="button"
            onClick={() => handleEdit(row)}
            className={isMobile
              ? `${mobileBtnBase} flex-1 bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-100`
              : 'text-violet-500 hover:text-violet-700 text-xs font-medium mr-1 btn-touch'}
          >
            Edit
          </button>
        )}

        {menu === 'monitor' ? (
          <>
            {rowIsCheating && (
              <button
                type="button"
                onClick={() => {
                  const studentInfo = findStudentByAnyId(siswaList, row.id_siswa);
                  setDeleteTarget({
                    type: 'buka_akses',
                    id_ujian: row.id_ujian,
                    id_siswa: row.id_siswa,
                    nama_siswa: studentInfo?.nama || row.id_siswa
                  });
                }}
                data-testid={isMobile ? 'btn-buka-akses-mobile' : 'btn-buka-akses'}
                className={isMobile
                  ? `${mobileBtnBase} flex-1 bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs`
                  : 'text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 px-3 py-1.5 rounded-lg text-xs font-semibold btn-touch transition-colors inline-flex items-center gap-1.5'}
              >
                <Unlock className="w-3.5 h-3.5 shrink-0" />
                Buka Akses Ujian
              </button>
            )}
            {!rowIsCheating && !isForceFinishedStatus(row) && String(row.status || '').toLowerCase().includes('mengerjakan') && (
              <button
                type="button"
                onClick={() => {
                  const studentInfo = findStudentByAnyId(siswaList, row.id_siswa);
                  setDeleteTarget({
                    type: 'selesai_paksa',
                    id_ujian: row.id_ujian,
                    id_siswa: row.id_siswa,
                    id_kelas: studentInfo?.id_kelas || ''
                  });
                }}
                className={isMobile
                  ? `${mobileBtnBase} flex-1 bg-red-50 text-red-700 border border-red-200 hover:bg-red-100`
                  : 'text-red-600 bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-lg text-xs font-semibold btn-touch transition-colors'}
              >
                Selesai Paksa
              </button>
            )}
            <button
              type="button"
              onClick={() => handleDelete(row)}
              className={isMobile
                ? `${mobileBtnBase} flex-1 bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100`
                : 'text-orange-600 bg-orange-50 hover:bg-orange-100 px-3 py-1.5 rounded-lg text-xs font-semibold btn-touch transition-colors'}
            >
              Reset Peserta
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => handleDelete(row)}
            className={isMobile
              ? `${mobileBtnBase} bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 px-4`
              : 'text-red-500 hover:text-red-600 text-xs font-medium btn-touch'}
          >
            Hapus
          </button>
        )}
      </div>
    );
  };

  const primaryFieldKey = getPrimaryFieldKey();
  const fullWidthMobileFields = new Set([
    'mengajar',
    'capaian_pembelajaran',
    'aktivitas',
    'pelanggaran',
    'terjawab',
    'nilai_asli',
    'nilai_katrol',
    'link_soal',
    'judul',
    'id_ujian'
  ]);

  return (
    <div className="flex flex-col gap-4 sm:gap-6 h-full p-0 sm:p-1 max-w-7xl mx-auto w-full min-w-0">
      
      <GenericModal 
        isOpen={modalOpen} 
        onClose={() => setModalOpen(false)} 
        schema={schema} 
        initialData={editingData} 
        colName={getColName()} 
      />

      {deleteTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 w-full max-w-sm shadow-2xl relative text-center">
            <h3 className="text-lg sm:text-xl font-bold text-slate-900 mb-2">
              {deleteTarget.type === 'kosongkan_data'
                ? 'Konfirmasi Kosongkan Data'
                : deleteTarget.type === 'reset_semua'
                  ? 'Konfirmasi Reset Semua'
                  : deleteTarget.type === 'selesai_paksa'
                    ? 'Selesai Paksa'
                    : deleteTarget.type === 'buka_akses'
                      ? 'Buka Akses Ujian'
                      : menu === 'monitor'
                        ? 'Konfirmasi Reset'
                        : 'Konfirmasi Hapus'}
            </h3>
            <p className="text-sm text-slate-500 mb-6 leading-relaxed">
              {deleteTarget.type === 'kosongkan_data'
                ? 'Yakin ingin mengosongkan seluruh data pada tabel ini? Aksi ini tidak dapat dikembalikan.'
                : deleteTarget.type === 'reset_semua'
                  ? 'Yakin ingin mereset seluruh ujian siswa di tabel ini? Aksi ini tidak dapat dikembalikan.'
                  : deleteTarget.type === 'selesai_paksa'
                    ? 'Yakin ingin menyelesaikan paksa ujian peserta ini? Status akan langsung berubah menjadi Dipaksa Selesai dan seluruh jawaban tersimpan akan dikirim ke Nilai Akhir.'
                    : deleteTarget.type === 'buka_akses'
                      ? 'Yakin ingin membuka kembali akses ujian peserta ini? Siswa dapat melanjutkan pengerjaan tanpa mengulang dari awal, dan seluruh jawaban yang sudah tersimpan tetap aman.'
                      : menu === 'monitor'
                        ? 'Yakin ingin mereset ujian siswa ini dari awal?'
                        : 'Yakin ingin menghapus data ini?'}
            </p>
            <div className="flex gap-3">
              <button type="button" onClick={() => setDeleteTarget(null)} className="flex-1 bg-slate-100 py-3 rounded-full hover:bg-slate-200 font-semibold text-slate-700 btn-touch min-h-[44px]">Batal</button>
              <button
                type="button"
                onClick={confirmDelete}
                className={`flex-1 ${
                  deleteTarget.type === 'buka_akses'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : deleteTarget.type === 'reset_semua'
                      ? 'bg-orange-600 hover:bg-orange-700'
                      : 'bg-red-600 hover:bg-red-700'
                } py-3 rounded-full text-white font-semibold btn-touch shadow-lg min-h-[44px]`}
              >
                {deleteTarget.type === 'kosongkan_data'
                  ? 'Kosongkan'
                  : deleteTarget.type === 'reset_semua'
                    ? 'Reset Semua'
                    : deleteTarget.type === 'selesai_paksa'
                      ? 'Selesai Paksa'
                      : deleteTarget.type === 'buka_akses'
                        ? 'Buka Akses'
                        : menu === 'monitor'
                          ? 'Reset'
                          : 'Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header & Responsive Toolbar Card */}
      <div className="bg-white border border-slate-200 p-4 sm:p-5 rounded-3xl sm:rounded-[2rem] space-y-3.5 w-full min-w-0">
        <div className="flex items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 bg-violet-500/10 text-violet-500 border border-violet-500/20 rounded-xl flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight truncate">{title}</h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-snug">
                {menu === 'input_cp'
                  ? 'Kelola tujuan pembelajaran yang dicapai pada sistem'
                  : menu === 'data_cp'
                    ? 'Kelola data TP pada sistem'
                    : menu === 'katrol'
                      ? 'Kelola nilai proses pada sistem'
                      : `Kelola data ${title.toLowerCase()} pada sistem`}
              </p>
            </div>
          </div>

          {!['rekap', 'katrol', 'monitor', 'koreksi', 'log_aktivitas'].includes(menu) && (
            <button
              type="button"
              onClick={handleAdd}
              data-testid="btn-add-data"
              className="bg-violet-600 hover:bg-violet-700 text-white h-10 px-3.5 sm:px-4 rounded-full flex items-center justify-center gap-1.5 shrink-0 btn-touch shadow-[0_4px_15px_rgba(139,92,246,0.3)] text-xs sm:text-sm font-semibold"
            >
              <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
              <span>Tambah</span>
            </button>
          )}
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 w-full pt-2 border-t border-slate-100">
          {/* Search Input */}
          <div className="relative w-full lg:w-64 lg:shrink-0">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input 
              type="text" 
              placeholder="Pencarian..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 pl-10 pr-4 h-10 rounded-full text-sm text-slate-800 outline-none focus:bg-white focus:border-violet-500"
            />
          </div>

          {/* All Filters & Utility Controls — Visible on BOTH Mobile and Desktop */}
          <div className="flex flex-wrap items-center gap-2 w-full lg:flex-1 lg:justify-end">
            {(menu === 'data_guru' || menu === 'data_siswa') && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="flex-1 sm:flex-none bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 h-10 px-3.5 rounded-full flex items-center justify-center shrink-0 btn-touch shadow-xs text-xs font-semibold gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Template {title.split(' ')[1]}</span>
                </button>
                <button
                  type="button"
                  onClick={handleUploadClick}
                  className="flex-1 sm:flex-none bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 h-10 px-3.5 rounded-full flex items-center justify-center shrink-0 btn-touch shadow-xs text-xs font-semibold gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>Upload Excel</span>
                </button>
              </>
            )}

            {['data_cp', 'input_cp', 'rekap', 'katrol', 'monitor', 'ujian', 'data_siswa', 'koreksi'].includes(menu) && (
              <>
                {menu === 'monitor' && user?.role === 'Admin' && (
                  <div className="flex items-center gap-2 border border-slate-200 rounded-full px-3 py-1 bg-slate-50 h-10 shrink-0">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Real-time</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={realTimeRefresh}
                      aria-label="Toggle Real-time Monitor"
                      onClick={() => {
                        const next = !realTimeRefresh;
                        setRealTimeRefresh(next);
                        safeLocalStorageSet('realtime_refresh_monitor', String(next));
                      }}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${realTimeRefresh ? 'bg-violet-600' : 'bg-slate-300'}`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${realTimeRefresh ? 'translate-x-4' : 'translate-x-0'}`}
                      />
                    </button>
                  </div>
                )}

                {menu === 'monitor' && !realTimeRefresh && (
                  <button
                    type="button"
                    onClick={async () => {
                      setLoading(true);
                      try {
                        const [res] = await Promise.all([
                          api.call('get_progres', {}),
                          refreshMonitorMeta()
                        ]);
                        setData(res.data || []);
                        toast('Data berhasil diperbarui', 'success');
                      } catch(err) {
                        toast('Gagal memuat data', 'error');
                      } finally {
                        setLoading(false);
                      }
                    }}
                    disabled={loading}
                    className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 h-10 px-3.5 rounded-full flex items-center justify-center shrink-0 btn-touch shadow-xs text-xs font-semibold gap-1.5"
                    title="Sinkronisasi Data Secara Manual"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-violet-500' : ''}`} />
                    <span>Refresh</span>
                  </button>
                )}

                {(menu === 'data_cp' || (menu === 'input_cp' && user?.role !== 'Pengawas' && user?.role !== 'Guru') || ['rekap', 'katrol', 'monitor', 'ujian', 'koreksi'].includes(menu)) && (
                  <select
                    aria-label="Filter Mata Pelajaran"
                    value={filterMapel}
                    onChange={(e) => setFilterMapel(e.target.value)}
                    className="flex-1 sm:flex-none min-w-[130px] sm:w-36 bg-white border border-slate-200 text-slate-700 h-10 px-3.5 rounded-full outline-none text-xs font-semibold focus:border-violet-500"
                  >
                    <option value="">Semua Mapel</option>
                    {mapelList.map(m => <option key={m.id} value={m.id}>{m.nama || m.id}</option>)}
                  </select>
                )}

                <select
                  aria-label="Filter Kelas"
                  value={filterKelas}
                  onChange={(e) => setFilterKelas(e.target.value)}
                  className="flex-1 sm:flex-none min-w-[130px] sm:w-36 bg-white border border-slate-200 text-slate-700 h-10 px-3.5 rounded-full outline-none text-xs font-semibold focus:border-violet-500"
                >
                  <option value="">Semua Kelas</option>
                  {kelasList.map(k => <option key={k.id} value={k.id}>{k.nama || k.id}</option>)}
                </select>

                {(menu === 'data_cp' || (menu === 'input_cp' && user?.role !== 'Pengawas' && user?.role !== 'Guru') || menu === 'rekap' || menu === 'katrol') && (
                  <button
                    type="button"
                    onClick={handleExportData}
                    className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 h-10 px-4 rounded-full flex items-center justify-center shrink-0 btn-touch shadow-xs text-xs font-semibold gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>Export</span>
                  </button>
                )}
              </>
            )}

            {menu === 'log_aktivitas' && (
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <input 
                  type="date"
                  value={logDateStart}
                  onChange={e => setLogDateStart(e.target.value)}
                  className="flex-1 sm:flex-none min-w-[135px] bg-white border border-slate-200 text-slate-700 h-10 px-3 rounded-full outline-none text-xs font-semibold focus:border-violet-500"
                  title="Tanggal Mulai"
                />
                <input 
                  type="date"
                  value={logDateEnd}
                  onChange={e => setLogDateEnd(e.target.value)}
                  className="flex-1 sm:flex-none min-w-[135px] bg-white border border-slate-200 text-slate-700 h-10 px-3 rounded-full outline-none text-xs font-semibold focus:border-violet-500"
                  title="Tanggal Akhir"
                />
                <input 
                  type="text"
                  value={logNamaFilter}
                  onChange={e => setLogNamaFilter(e.target.value)}
                  placeholder="Filter Nama..."
                  className="w-full sm:w-40 bg-white border border-slate-200 text-slate-700 h-10 px-3.5 rounded-full outline-none text-xs font-semibold focus:border-violet-500"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {menu === 'monitor' && !loading && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl px-3 py-3 sm:px-3.5 flex items-center justify-between gap-2">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 leading-tight">Sedang Mengerjakan</span>
              <span className="text-lg sm:text-xl font-bold font-mono text-amber-600 shrink-0">
                {filteredData.filter(r => !isCheatingStatus(r) && !isForceFinishedStatus(r) && String(r.status || '').toLowerCase().includes('mengerjakan')).length}
              </span>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl px-3 py-3 sm:px-3.5 flex items-center justify-between gap-2">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 leading-tight">Selesai Normal</span>
              <span className="text-lg sm:text-xl font-bold font-mono text-emerald-600 shrink-0">
                {filteredData.filter(r => !isCheatingStatus(r) && !isForceFinishedStatus(r) && String(r.status || '').toLowerCase() === 'selesai').length}
              </span>
            </div>
            <div className={`rounded-2xl px-3 py-3 sm:px-3.5 flex items-center justify-between gap-2 border ${
              filteredData.some(r => !isCheatingStatus(r) && isForceFinishedStatus(r))
                ? 'bg-orange-50 border-orange-300 text-orange-800'
                : 'bg-white border-slate-200 text-slate-500'
            }`}>
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider leading-tight">Dipaksa Selesai</span>
              <span className="text-lg sm:text-xl font-bold font-mono text-orange-600 shrink-0">
                {filteredData.filter(r => !isCheatingStatus(r) && isForceFinishedStatus(r)).length}
              </span>
            </div>
            <div className={`rounded-2xl px-3 py-3 sm:px-3.5 flex items-center justify-between gap-2 border ${
              filteredData.some(r => isCheatingStatus(r))
                ? 'bg-rose-50 border-rose-300 text-rose-700'
                : 'bg-white border-slate-200 text-slate-500'
            }`}>
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 leading-tight">
                <ShieldAlert className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-600 shrink-0" />
                Terindikasi Curang
              </span>
              <span className="text-lg sm:text-xl font-bold font-mono text-rose-600 shrink-0">
                {filteredData.filter(r => isCheatingStatus(r)).length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAttendanceView(prev => (prev === 'logged_in' ? 'none' : 'logged_in'))}
              className={`rounded-2xl px-3 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-1.5 border text-left transition-colors cursor-pointer ${
                attendanceView === 'logged_in'
                  ? 'bg-sky-50 border-sky-300 text-sky-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 leading-tight">
                <UserCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-600 shrink-0" />
                Sudah Login
              </span>
              <span className="text-lg sm:text-xl font-bold font-mono text-sky-600 flex items-center gap-0.5 shrink-0">
                {monitorAttendance.sudahLoginBelumMulai.length}
                {attendanceView === 'logged_in' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setAttendanceView(prev => (prev === 'not_logged_in' ? 'none' : 'not_logged_in'))}
              className={`rounded-2xl px-3 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-1.5 border text-left transition-colors cursor-pointer ${
                attendanceView === 'not_logged_in'
                  ? 'bg-slate-100 border-slate-300 text-slate-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 leading-tight">
                <UserX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-500 shrink-0" />
                Belum Login
              </span>
              <span className="text-lg sm:text-xl font-bold font-mono text-slate-700 flex items-center gap-0.5 shrink-0">
                {monitorAttendance.belumLogin.length}
                {attendanceView === 'not_logged_in' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </span>
            </button>
          </div>

          {attendanceView !== 'none' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  {attendanceView === 'logged_in'
                    ? `Siswa Sudah Login Namun Belum Mulai Ujian (${monitorAttendance.sudahLoginBelumMulai.length})`
                    : `Siswa Belum Login Hari Ini (${monitorAttendance.belumLogin.length})`}
                </h4>
                <button
                  type="button"
                  onClick={refreshMonitorMeta}
                  className="text-xs font-semibold text-violet-600 hover:text-violet-700 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Perbarui Status Login
                </button>
              </div>
              {(() => {
                const list =
                  attendanceView === 'logged_in'
                    ? monitorAttendance.sudahLoginBelumMulai
                    : monitorAttendance.belumLogin;
                if (list.length === 0) {
                  return (
                    <p className="text-xs text-slate-500">
                      {attendanceView === 'logged_in'
                        ? 'Semua siswa yang sudah login telah masuk ke lembar pengerjaan ujian.'
                        : 'Seluruh siswa pada filter ini sudah tercatat login.'}
                    </p>
                  );
                }
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {list.map((s) => {
                      const kelasNama =
                        kelasList.find((k) => normalizeId(k.id) === normalizeId(s.id_kelas))?.nama ||
                        String(s.id_kelas || '-');
                      return (
                        <div
                          key={s.id}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 truncate">{s.nama || s.id}</p>
                            <p className="text-[11px] text-slate-500 font-mono">{s.username || '-'}</p>
                          </div>
                          <span className="shrink-0 ml-2 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-bold text-slate-600">
                            Kelas {kelasNama}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 bg-white border border-slate-200 rounded-3xl sm:rounded-[2rem] overflow-hidden flex flex-col relative w-full min-w-0">
        {loading ? (
          <div className="flex-1 py-16 px-4 flex flex-col items-center justify-center text-slate-500 gap-3">
            <div className="w-8 h-8 border-4 border-violet-500 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm font-medium">Memuat data...</span>
          </div>
        ) : filteredData.length === 0 ? (
          <div className="flex-1 py-16 px-4 flex flex-col items-center justify-center text-slate-500 text-center">
            <Layers className="w-14 h-14 text-slate-300 mb-3" />
            <p className="text-sm font-medium">Data belum tersedia untuk filter saat ini</p>
            {!['rekap', 'katrol', 'monitor', 'koreksi', 'log_aktivitas'].includes(menu) && (
              <button
                type="button"
                onClick={handleAdd}
                className="mt-4 px-6 py-2.5 bg-violet-600 text-sm font-semibold text-white rounded-full btn-touch shadow-[0_4px_15px_rgba(139,92,246,0.3)]"
              >
                Tambah Data Awal
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card List View (< 768px) — Every Field & Action Directly Accessible Without Horizontal Scrolling */}
            <div className="md:hidden divide-y divide-slate-100 p-3 space-y-3 bg-slate-50/50" data-testid="mobile-data-cards">
              <div className="flex items-center justify-between px-1 pb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Menampilkan {filteredData.length} data
                </span>
              </div>
              {filteredData.map((row, i) => {
                const rowIsCheating = isCheatingStatus(row);
                const statusKey = schema.includes('status')
                  ? 'status'
                  : schema.includes('status_koreksi')
                    ? 'status_koreksi'
                    : null;
                const detailFields = schema.filter(c => c !== primaryFieldKey && c !== statusKey);

                return (
                  <div
                    key={row.id || i}
                    className={`rounded-2xl border p-4 space-y-3 shadow-xs ${
                      rowIsCheating
                        ? 'bg-rose-50/70 border-rose-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        {primaryFieldKey && (
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                            {getColumnLabel(primaryFieldKey)}
                          </p>
                        )}
                        <h4 className="font-bold text-sm sm:text-base text-slate-900 leading-snug break-words">
                          {getPrimaryDisplayText(row, primaryFieldKey)}
                        </h4>
                      </div>
                      {statusKey && (
                        <div className="shrink-0">
                          {renderFieldContent(row, statusKey, rowIsCheating, true)}
                        </div>
                      )}
                    </div>

                    {/* Detail Fields Grid */}
                    {detailFields.length > 0 && (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-2 border-t border-slate-100 text-xs">
                        {detailFields.map(c => (
                          <div
                            key={c}
                            className={`min-w-0 ${fullWidthMobileFields.has(c) ? 'col-span-2' : ''}`}
                          >
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                              {getColumnLabel(c)}
                            </p>
                            <div className="text-xs text-slate-700">
                              {renderFieldContent(row, c, rowIsCheating, true)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Card Action Buttons */}
                    {menu !== 'log_aktivitas' && (
                      <div className="pt-3 border-t border-slate-100">
                        {renderActionButtons(row, rowIsCheating, true)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View (>= 768px) */}
            <div className="hidden md:block overflow-x-auto custom-scrollbar flex-1 w-full relative">
              <table className="w-full text-left text-sm whitespace-nowrap text-slate-700 min-w-[800px]">
                <thead className="bg-slate-50 text-slate-800 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    {schema.map(c => (
                      <th key={c} className="px-6 py-4 font-semibold uppercase text-xs tracking-wider text-slate-500">
                        {c === 'nilai_katrol'
                          ? 'NILAI AKHIR'
                          : c === 'nilai_kkm'
                            ? 'NILAI KKTP'
                            : c === 'capaian_pembelajaran' && (menu === 'input_cp' || menu === 'data_cp')
                              ? 'TUJUAN PEMBELAJARAN'
                              : c.replace(/_/g, ' ')}
                      </th>
                    ))}
                    {menu !== 'log_aktivitas' && (
                      <th className="px-6 py-4 font-semibold uppercase text-xs tracking-wider text-slate-500 text-right">Aksi</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredData.map((row, i) => {
                    const rowIsCheating = isCheatingStatus(row);
                    return (
                      <motion.tr 
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(i * 0.03, 0.3) }}
                        key={row.id || i} 
                        className={`${rowIsCheating ? 'bg-rose-50/50 hover:bg-rose-50' : 'hover:bg-slate-100/40'} transition-colors group`}
                      >
                        {schema.map((c) => (
                          <td key={c} className="px-6 py-4">
                            {renderFieldContent(row, c, rowIsCheating, false)}
                          </td>
                        ))}
                        {menu !== 'log_aktivitas' && (
                          <td className="px-6 py-4 text-right">
                            {renderActionButtons(row, rowIsCheating, false)}
                          </td>
                        )}
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {(menu === 'rekap' || menu === 'katrol') && (user?.role === 'Guru' || user?.role === 'Pengawas') && filteredData.length > 0 && !loading && (
          <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap justify-end items-center px-4 sm:px-6 gap-2.5">
            <button 
              type="button"
              onClick={handleProsesSemua} 
              className="w-full sm:w-auto px-6 py-2.5 min-h-[44px] bg-violet-600 text-white font-semibold rounded-full hover:bg-violet-700 btn-touch shadow-[0_4px_15px_rgba(139,92,246,0.3)] text-sm flex items-center justify-center gap-2"
            >
              Proses Semua Siswa
            </button>
          </div>
        )}
        {menu === 'monitor' && filteredData.length > 0 && !loading && (
          <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap justify-end items-center px-4 sm:px-6 gap-2.5">
            {user?.role === 'Admin' && (
              <button 
                type="button"
                onClick={() => setDeleteTarget({ type: 'kosongkan_data' })} 
                className="w-full sm:w-auto px-6 py-2.5 min-h-[44px] bg-red-600 text-white font-semibold rounded-full hover:bg-red-700 btn-touch shadow-[0_4px_15px_rgba(220,38,38,0.3)] text-sm flex items-center justify-center gap-2"
              >
                Kosongkan Data
              </button>
            )}
            <button 
              type="button"
              onClick={() => setDeleteTarget({ type: 'reset_semua' })} 
              className="w-full sm:w-auto px-6 py-2.5 min-h-[44px] bg-orange-600 text-white font-semibold rounded-full hover:bg-orange-700 btn-touch shadow-[0_4px_15px_rgba(234,88,12,0.3)] text-sm flex items-center justify-center gap-2"
            >
              Reset Semua Peserta
            </button>
          </div>
        )}
        {user?.role === 'Admin' && ['data_guru', 'data_siswa', 'ujian', 'data_mapel', 'data_kelas', 'rekap'].includes(menu) && filteredData.length > 0 && !loading && (
          <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap justify-end items-center px-4 sm:px-6">
            <button 
              type="button"
              onClick={() => setDeleteTarget({ type: 'kosongkan_data' })} 
              className="w-full sm:w-auto px-6 py-2.5 min-h-[44px] bg-red-600 text-white font-semibold rounded-full hover:bg-red-700 btn-touch shadow-[0_4px_15px_rgba(220,38,38,0.3)] text-sm flex items-center justify-center gap-2"
            >
              Kosongkan Data
            </button>
          </div>
        )}
      </div>

      {kunciModalUjian && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60">
          <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-6 w-full max-w-4xl shadow-2xl relative flex flex-col max-h-[92dvh]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-xl font-bold text-slate-900">Set Kunci Jawaban, Jenis Soal & Bobot</h3>
                <p className="text-sm text-slate-500 mt-0.5">
                  Ujian: <span className="font-semibold text-slate-800">{kunciModalUjian.judul}</span>
                </p>
              </div>
              {(() => {
                const total = Number(kunciModalUjian.jml_soal) || 0;
                let pgCount = 0;
                let pgkCount = 0;
                for (let n = 1; n <= total; n++) {
                  if (getActiveJenis(n) === 'PG_KOMPLEKS') pgkCount++;
                  else pgCount++;
                }
                return (
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-xl">
                      PG: {pgCount}
                    </span>
                    <span className="text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-1.5 rounded-xl">
                      PG Kompleks: {pgkCount}
                    </span>
                  </div>
                );
              })()}
            </div>
            
            {hasPerClassKunciMode(kunciModalUjian) && (
              <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl mb-4">
                <label className="block text-xs font-bold text-violet-600 uppercase tracking-wider mb-2">
                  Pilih Kelas untuk Kunci Jawaban
                </label>
                {(() => {
                  const eligibleClasses = getEligibleKunciClasses(kunciModalUjian);
                  if (eligibleClasses.length === 0) {
                    return (
                      <p className="text-xs text-red-500 font-semibold italic">
                        Peringatan: Belum ada kelas yang diisi link soal khusus di input soal ujian! Harap isi minimal satu link soal kelas di detail ujian terlebih dahulu.
                      </p>
                    );
                  }
                  return (
                    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                      <select
                        className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 outline-none cursor-pointer focus:border-violet-500 hover:bg-slate-50 transition-colors w-full sm:w-64"
                        value={selectedKelasId}
                        onChange={(e) => setSelectedKelasId(e.target.value)}
                      >
                        {eligibleClasses.map(kls => (
                          <option key={kls.id} value={kls.id}>{kls.nama || kls.id}</option>
                        ))}
                      </select>
                      <span className="text-[10px] text-slate-500 italic leading-snug">
                        Jenis soal, kunci jawaban, dan bobot akan disimpan khusus untuk kelas {kelasList.find(k => k.id === selectedKelasId)?.nama || selectedKelasId} yang Anda pilih.
                      </span>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="flex-1 overflow-y-auto mb-6 pr-2 custom-scrollbar">
              {hasPerClassKunciMode(kunciModalUjian) && !selectedKelasId ? (
                <div className="text-center py-12 text-slate-400 text-sm">
                  Silakan isi link soal kelas terlebih dahulu di detail ujian agar kelas tersebut dapat dikonfigurasi kunci jawabannya.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {Array.from({ length: Number(kunciModalUjian.jml_soal) || 0 }).map((_, i) => {
                    const num = i + 1;
                    const jenis = getActiveJenis(num);
                    const isComplex = jenis === 'PG_KOMPLEKS';
                    const opsiList = Number(kunciModalUjian.jml_opsi) === 5 ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C', 'D'];
                    const selectedOpts = parseAnswerOptions(getActiveKunci(num));

                    return (
                      <div
                        key={num}
                        className={`flex flex-col p-3.5 rounded-2xl border smooth-transition ${
                          isComplex
                            ? 'bg-indigo-50/40 border-indigo-200 focus-within:border-indigo-500'
                            : 'bg-slate-50 border-slate-200/80 focus-within:border-violet-500'
                        }`}
                      >
                        <div className="flex justify-between items-center gap-2 mb-2.5">
                          <span className="text-xs font-bold text-slate-800">No {num}</span>
                          <div
                            className="inline-flex bg-white border border-slate-200 rounded-lg p-0.5 shrink-0"
                            role="group"
                            aria-label={`Jenis soal nomor ${num}`}
                          >
                            <button
                              type="button"
                              aria-pressed={!isComplex}
                              onClick={() => setActiveJenis(num, 'PG')}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                                !isComplex
                                  ? 'bg-violet-600 text-white shadow-xs'
                                  : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              PG
                            </button>
                            <button
                              type="button"
                              aria-pressed={isComplex}
                              onClick={() => setActiveJenis(num, 'PG_KOMPLEKS')}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                                isComplex
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              PG Kompleks
                            </button>
                          </div>
                        </div>

                        <div className="mb-2.5">
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                              {isComplex ? 'Kunci (>1 Jawaban)' : 'Kunci (1 Jawaban)'}
                            </label>
                            <span
                              className={`text-[10px] font-bold ${
                                isComplex
                                  ? selectedOpts.length >= 2
                                    ? 'text-indigo-700'
                                    : 'text-amber-600'
                                  : 'text-violet-700'
                              }`}
                            >
                              {selectedOpts.length > 0 ? selectedOpts.join(', ') : '-'}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            {opsiList.map(o => {
                              const isSelected = selectedOpts.includes(o);
                              if (isComplex) {
                                return (
                                  <button
                                    key={o}
                                    type="button"
                                    aria-pressed={isSelected}
                                    aria-label={`No ${num} Opsi ${o}`}
                                    onClick={() => toggleActiveComplexKunci(num, o)}
                                    className={`h-8 min-w-[34px] px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                                      isSelected
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                        : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-400'
                                    }`}
                                  >
                                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                    <span>{o}</span>
                                  </button>
                                );
                              }
                              return (
                                <button
                                  key={o}
                                  type="button"
                                  aria-pressed={isSelected}
                                  aria-label={`No ${num} Opsi ${o}`}
                                  onClick={() => setActiveSingleKunci(num, o)}
                                  className={`w-8 h-8 rounded-full border text-xs font-bold flex items-center justify-center transition-all cursor-pointer ${
                                    isSelected
                                      ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                                      : 'bg-white text-slate-600 border-slate-200 hover:border-violet-400'
                                  }`}
                                >
                                  {o}
                                </button>
                              );
                            })}
                          </div>
                          {isComplex && selectedOpts.length < 2 && (
                            <p className="text-[10px] text-amber-600 font-medium mt-1">
                              Pilih lebih dari 1 opsi jawaban benar
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 mt-auto">
                          <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                            Bobot
                          </label>
                          <input
                            type="number"
                            placeholder="1"
                            min="1"
                            aria-label={`Bobot soal nomor ${num}`}
                            className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 outline-none w-20 text-center focus:border-violet-500"
                            value={getActiveBobot(num)}
                            onChange={(e) => setActiveBobot(num, e.target.value)}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3 shrink-0 pt-4 border-t border-slate-100">
              <button 
                type="button"
                onClick={() => setKunciModalUjian(null)} 
                className="w-full sm:w-auto px-6 py-3 min-h-[44px] bg-slate-100 text-slate-700 font-semibold rounded-full hover:bg-slate-200 btn-touch"
              >
                Batal
              </button>
              <button 
                type="button"
                onClick={handleSaveKunci}
                disabled={hasPerClassKunciMode(kunciModalUjian) && !selectedKelasId}
                className="w-full sm:w-auto px-6 py-3 min-h-[44px] bg-violet-600 text-white font-semibold rounded-full hover:bg-violet-700 btn-touch shadow-[0_4px_15px_rgba(139,92,246,0.3)] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Simpan Kunci & Bobot
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
