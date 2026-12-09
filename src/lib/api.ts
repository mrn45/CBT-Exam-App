import { User, Ujian, Settings, Soal, DashboardStats } from '../types';
import { db, auth } from './firebase';
import { collection, doc, deleteDoc, getDocs, getDoc, getDocFromServer, setDoc, updateDoc, writeBatch, query, where, onSnapshot, orderBy } from 'firebase/firestore';
import { gradeObjectiveAnswers, JenisSoal } from './questionTypes';
import { computeDashboardStats, makeProgresDocId, normalizeId } from './examMonitoring';
import {
  buildForceFinishPayloads,
  buildReopenExamPayload,
  isForceFinishedStatus,
  STATUS_DIPAKSA_SELESAI
} from './forceFinish';
import {
  isTokenFeatureEnabled,
  shouldRequireStudentToken,
  evaluateTokenVerification,
  sanitizeSettingsPayload
} from './tokenSettings';
import { examMatchesClass, isExamMultiClass } from './examClasses';

const dPDF = 'data:application/pdf;base64,JVBERi0xLjcKCjEgMCBvYmogICUgZW50cnkgcG9pbnQKPDwKICAvVHlwZSAvQ2F0YWxvZwogIC9QYWdlcyAyIDAgUgo+PgplbmRvYmoKCjIgMCBvYmoKPDwKICAvVHlwZSAvUGFnZXMKICAvTWVkaWFCb3ggWyAwIDAgMjAwIDIwMCBdCiAgL0NvdW50IDEKICAvS2lkcyBbIDMgMCBSIF0KPj4KZW5kb2JqCgozIDAgb2JqCjw8CiAgL1R5cGUgL1BhZ2UKICAvUGFyZW50IDIgMCBSCiAgL1Jlc291cmNlcyA8PAogICAgL0ZvbnQgPDwKICAgICAgL0YxIDQgMCBSCgogICAgPj4KICA+PgogIC9Db250ZW50cyA1IDAgUgo+PgplbmRvYmoKCjQgMCBvYmoKPDwKICAvVHlwZSAvRm9udAogIC9TdWJ0eXBlIC9UeXBlMQogIC9CYXNlRm9udCAvVGltZXMtUm9tYW4KPj4KZW5kb2JqCgo1IDAgb2JqICAlIHBhZ2UgY29udGVudAo8PAogIC9MZW5ndGggNDQKPj4Kc3RyZWFtCkJUCjcwIDUwIFRECi9GMSAxMiBUZgooSGVsbG8sIHdvcmxkISkgVGoKRVQKZW5kc3RyZWFtCmVuZG9iagoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDEwIDAwMDAwIG4gCjAwMDAwMDAwNjggMDAwMDAgbiAKMDAwMDAwMDE2NyAwMDAwMCBuIAowMDAwMDAwMjk2IDAwMDAwIG4gCjAwMDAwMDAzODQgMDAwMDAgbiAKdHJhaWxlcgo8PAogIC9TaXplIDYKICAvUk9PVCAxIDAgUgo+PgpzdGFydHhyZWYKNDc5CiUlRU9GCg==';
const pastTimeStr = new Date(Date.now() - 3600000).toISOString().slice(0, 16);

// SEEDER DATA
const mockSettings: Settings = { appName: 'CBT SMART APP', adminName: 'Ahmad Hanafi', current_token: 'A1B2C3', token_expiry: Date.now() + 300000, namaSekolah: 'SMP Islam Assyafiiyah', auto_katrol_kkm: true, logo_instansi: '', fitur_katrol: true };
const mockUsers = [ 
  { id: 'U1', username: 'admin', password: '51001n', role: 'Admin', nama: 'Administrator' }
];
const mockKelas: any[] = [];
const mockMapel: any[] = [];
const mockGuru: any[] = [];
const mockSiswa: any[] = [];
const mockUjian: any[] = [];
const mockSoal: any[] = [];

let seedChecked = false;
async function ensureSeeded() {
  if (seedChecked) return;
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    if (usersSnap.empty) {
      console.log("Database empty. Seeding...");
      const b = writeBatch(db);
      b.set(doc(db, 'settings', 'global'), mockSettings);
      mockUsers.forEach(u => b.set(doc(db, 'users', u.id), u));
      await b.commit();
      console.log("Seed complete.");
    } else {
      const u2Snap = await getDoc(doc(db, 'users', 'U2'));
      if (u2Snap.exists()) {
        console.log("Old mocks detected. Cleaning up...");
        const b = writeBatch(db);
        b.delete(doc(db, 'users', 'U2'));
        b.delete(doc(db, 'users', 'U3'));
        b.delete(doc(db, 'users', 'U4'));
        b.delete(doc(db, 'guru', 'G1'));
        b.delete(doc(db, 'siswa', 'S1'));
        b.delete(doc(db, 'siswa', 'S2'));
        b.delete(doc(db, 'kelas', 'K1'));
        b.delete(doc(db, 'kelas', 'K2'));
        b.delete(doc(db, 'mapel', 'M1'));
        b.delete(doc(db, 'mapel', 'M2'));
        b.delete(doc(db, 'ujian', 'UJ1'));
        b.delete(doc(db, 'soal', 'Soal1'));
        b.delete(doc(db, 'soal', 'Soal2'));
        b.delete(doc(db, 'soal', 'Soal3'));
        b.delete(doc(db, 'soal', 'Soal4'));
        b.delete(doc(db, 'soal', 'Soal5'));
        b.update(doc(db, 'users', 'U1'), { password: '51001n' });
        await b.commit();
        console.log("Cleanup complete.");
      }
    }
    seedChecked = true;
  } catch (e) {
    console.warn("Seeding failed or permissions delayed:", e);
    // don't set seedChecked to true, try again later or gracefully degrade
  }
}

class FirestoreAPI {
  async getCol(path: string): Promise<any[]> {
    const snap = await getDocs(collection(db, path));
    return snap.docs.map(d => ({ ...d.data(), id: d.id }));
  }

  private async resolveExamTotalSoal(idUjian: string, fallbackTotal?: number): Promise<number> {
    if (typeof fallbackTotal === 'number' && fallbackTotal > 0) return fallbackTotal;
    try {
      const uSnap = await getDoc(doc(db, 'ujian', idUjian));
      if (uSnap.exists()) {
        const d = uSnap.data();
        return (Number(d.jml_soal) || 0) + (Number(d.jml_essay) || 0);
      }
    } catch {
      // Ignore fallback lookup errors
    }
    return 0;
  }

  /**
   * Reads `settings/global` directly from the Firestore server so student login and
   * token verification NEVER rely on stale client cache after Admin toggles token ON/OFF.
   */
  private async fetchFreshGlobalSettings(): Promise<Settings | null> {
    const ref = doc(db, 'settings', 'global');
    try {
      const serverSnap = await getDocFromServer(ref);
      return serverSnap.exists() ? (serverSnap.data() as Settings) : null;
    } catch {
      try {
        const cachedSnap = await getDoc(ref);
        return cachedSnap.exists() ? (cachedSnap.data() as Settings) : null;
      } catch {
        return null;
      }
    }
  }

  async subscribe(action: string, payload: any, cb: (data: any)=>void) {
    await ensureSeeded();
    let colName = '';
    if (action === 'get_kelas') colName = 'kelas';
    else if (action === 'get_mapel') colName = 'mapel';
    else if (action === 'get_guru') colName = 'guru';
    else if (action === 'get_siswa') colName = 'siswa';
    else if (action === 'get_ujian') colName = 'ujian';
    else if (action === 'get_all_cp') colName = 'capaian_pembelajaran';
    else if (action === 'get_rekap') colName = 'nilai';
    else if (action === 'get_progres') colName = 'progres';
    else if (action === 'get_bank_soal') colName = 'soal';
    else if (action === 'get_log_aktivitas') colName = 'log_aktivitas';
    
    if (colName) {
      const q = colName === 'log_aktivitas' ? query(collection(db, colName), orderBy('timestamp', 'desc')) : collection(db, colName);
      return onSnapshot(q, (snap) => {
        cb(snap.docs.map(d => ({ ...d.data(), id: d.id })));
      }, (err) => {
        console.warn("Snapshot error:", err);
      });
    }
    
    if (action === 'get_dashboard_stats') {
      const state: any = {
        guru: [],
        siswa: [],
        mapel: [],
        kelas: [],
        ujian: [],
        nilai: [],
        progres: [],
        log_aktivitas: []
      };
      const notify = () => {
        cb(
          computeDashboardStats({
            guru: state.guru,
            siswa: state.siswa,
            mapel: state.mapel,
            kelas: state.kelas,
            ujian: state.ujian,
            nilai: state.nilai,
            progres: state.progres,
            logs: state.log_aktivitas
          })
        );
      };
      
      const unsubs = ['guru', 'siswa', 'mapel', 'kelas', 'ujian', 'nilai', 'progres', 'log_aktivitas'].map(col => {
         return onSnapshot(collection(db, col), (snap) => {
            state[col] = snap.docs.map(d => ({ ...d.data(), id: d.id }));
            notify();
         }, (err) => console.warn("Snapshot error (stats):", err));
      });
      
      return () => unsubs.forEach(u => u());
    }
    
    if (action === 'get_ujian_siswa') {
      const sId = normalizeId(payload?.id_siswa);
      let refreshTimer: ReturnType<typeof setTimeout> | null = null;
      const triggerRefresh = () => {
        if (refreshTimer !== null) clearTimeout(refreshTimer);
        refreshTimer = setTimeout(async () => {
          const res = await this.call('get_ujian_siswa', payload);
          cb(res.data);
        }, 80);
      };

      const unsubs: Array<() => void> = [
        onSnapshot(collection(db, 'ujian'), triggerRefresh, (err) =>
          console.warn('Snapshot error (ujian_siswa/ujian):', err)
        )
      ];

      if (sId) {
        unsubs.push(
          onSnapshot(
            query(collection(db, 'progres'), where('id_siswa', '==', sId)),
            triggerRefresh,
            (err) => console.warn('Snapshot error (ujian_siswa/progres):', err)
          ),
          onSnapshot(
            query(collection(db, 'nilai'), where('id_siswa', '==', sId)),
            triggerRefresh,
            (err) => console.warn('Snapshot error (ujian_siswa/nilai):', err)
          )
        );
      }

      return () => {
        if (refreshTimer !== null) clearTimeout(refreshTimer);
        unsubs.forEach((u) => u());
      };
    }

    if (action === 'get_settings') {
      return onSnapshot(
        doc(db, 'settings', 'global'),
        (snap) => {
          cb(snap.exists() ? (snap.data() as Settings) : mockSettings);
        },
        (err) => console.warn('Snapshot error (settings):', err)
      );
    }

    // fallback
    this.call(action, payload).then(r => cb(r.data));
    return () => {};
  }

  async call(action: string, payload: any = {}): Promise<{ success: boolean; data?: any; message?: string; require_token?: boolean; temp_data?: any; force_submit?: boolean }> {
    await ensureSeeded();
    
    try {
      switch (action) {
      case 'get_settings': {
        const freshSettings = await this.fetchFreshGlobalSettings();
        return { success: true, data: freshSettings || mockSettings };
      }
        
      case 'save_settings': {
        const cleanPayload = sanitizeSettingsPayload(payload);
        await setDoc(doc(db, 'settings', 'global'), { ...cleanPayload, updatedAt: Date.now() }, { merge: true });
        return { success: true, message: 'Settings saved' };
      }

      case 'set_fitur_token': {
        const enabled = isTokenFeatureEnabled({ fitur_token: payload.fitur_token });
        await setDoc(
          doc(db, 'settings', 'global'),
          { fitur_token: enabled, updatedAt: Date.now() },
          { merge: true }
        );
        return { success: true, data: { fitur_token: enabled } };
      }

      case 'get_kartu_settings': {
        const kartuSnap = await getDoc(doc(db, 'settings', 'kartu_ujian'));
        return { success: true, data: kartuSnap.exists() ? kartuSnap.data() : null };
      }

      case 'save_kartu_settings':
        await setDoc(doc(db, 'settings', 'kartu_ujian'), payload, { merge: true });
        return { success: true, message: 'Pengaturan kartu ujian disimpan' };
        
      case 'tambah_admin_baru':
        await setDoc(doc(collection(db, 'users')), { 
           username: payload.username, 
           password: payload.password, 
           role: 'Admin', 
           nama: payload.nama,
           institusi: payload.institusi, // visual marker for isolated tenant
           created_at: new Date().toISOString()
        });
        return { success: true, message: 'Admin dan database berhasil diprovisikan' };

      case 'add_activity_log':
        await setDoc(doc(collection(db, 'log_aktivitas')), {
          id_user: payload.id_user,
          nama_user: payload.nama_user,
          role: payload.role,
          aktivitas: payload.aktivitas,
          timestamp: Date.now()
        });
        return { success: true };

      case 'get_admins':
        const adminSnap = await getDocs(query(collection(db, 'users'), where('role', '==', 'Admin')));
        return { success: true, data: adminSnap.docs.map(g => ({ id: g.id, ...g.data() })) };

      case 'delete_admin':
        const targetAdmin = await getDoc(doc(db, 'users', payload.id));
        if(targetAdmin.exists()) {
           const institusi = targetAdmin.data().institusi;
           if(institusi) {
              // Delete all users sharing this institusi
              const tUsers = await getDocs(query(collection(db, 'users'), where('institusi', '==', institusi)));
              for (const u of tUsers.docs) {
                 await deleteDoc(doc(db, 'users', u.id));
              }
              // Delete all guru, siswa, kelas, mapel, ujian, soal, nilai, dll (simplified query if tenant)
              const collectionsToDelete = ['guru', 'siswa', 'kelas', 'mapel', 'ujian', 'bank_soal', 'nilai', 'progres'];
              for (const colName of collectionsToDelete) {
                  const items = await getDocs(query(collection(db, colName), where('institusi', '==', institusi)));
                  for (const item of items.docs) {
                      await deleteDoc(doc(db, colName, item.id));
                  }
              }
           } else {
              await deleteDoc(doc(db, 'users', payload.id));
           }
        }
        return { success: true, message: 'Admin dan seluruh datanya berhasil dihapus' };

      case 'force_new_token':
        const newToken = Math.random().toString(36).substring(2, 8).toUpperCase();
        const newExpiry = Date.now() + (10 * 60000); // 10 mins
        await updateDoc(doc(db, 'settings', 'global'), { current_token: newToken, token_expiry: newExpiry });
        return { success: true, data: { token: newToken, expiry: newExpiry } };
      
      case 'login': {
        const usernameStr = String(payload.username || '').trim();
        const passwordStr = String(payload.password || '').trim();
        const usernameNum = Number(usernameStr);
        const usernamesToTry = isNaN(usernameNum) ? [usernameStr] : [usernameStr, usernameNum];

        const finalizeStudentLogin = async (studentUser: any) => {
          const freshSettings = await this.fetchFreshGlobalSettings();
          const requireToken = shouldRequireStudentToken({
            role: studentUser.role || 'Siswa',
            settings: freshSettings
          });
          if (requireToken) {
            return { success: true, require_token: true, temp_data: studentUser };
          }
          return { success: true, data: studentUser };
        };

        const uSnap = await getDocs(query(collection(db, 'users'), where('username', 'in', usernamesToTry)));
        if (!uSnap.empty) {
          const matchedUser = uSnap.docs.find(d => String(d.data().password || '').trim() === passwordStr);
          if (matchedUser) {
            const u: any = { id: matchedUser.id, ...matchedUser.data() };
            if (String(u.role || '').trim().toLowerCase() === 'siswa') {
              const sSnap = await getDocs(query(collection(db, 'siswa'), where('username', 'in', usernamesToTry)));
              if (!sSnap.empty) {
                const s: any = sSnap.docs[0].data();
                const canonicalStudentId = sSnap.docs[0].id;
                const studentUser = {
                  ...u,
                  role: 'Siswa',
                  id: canonicalStudentId,
                  id_siswa: canonicalStudentId,
                  id_kelas: normalizeId(s.id_kelas)
                };
                return await finalizeStudentLogin(studentUser);
              }
              return await finalizeStudentLogin({
                ...u,
                role: 'Siswa',
                id_siswa: u.id_siswa || u.id,
                id_kelas: normalizeId(u.id_kelas)
              });
            }
            if (u.role === 'Pengawas') {
              const gSnap = await getDocs(query(collection(db, 'guru'), where('username', 'in', usernamesToTry)));
              if (!gSnap.empty) {
                const g: any = { ...gSnap.docs[0].data(), id: gSnap.docs[0].id };
                u.mengajar = g.mengajar; u.id = g.id;
              }
            }
            return { success: true, data: u };
          }
        }

        // Check Guru
        const gSnap = await getDocs(query(collection(db, 'guru'), where('username', 'in', usernamesToTry)));
        if (!gSnap.empty) {
          const matchedGuru = gSnap.docs.find(d => String(d.data().password || '').trim() === passwordStr);
          if (matchedGuru) {
            const g = { ...matchedGuru.data(), id: matchedGuru.id } as any;
            return { success: true, data: { id: g.id, username: g.username, role: 'Pengawas', nama: g.nama, mengajar: g.mengajar } };
          }
        }

        // Check Siswa
        const sSnap = await getDocs(query(collection(db, 'siswa'), where('username', 'in', usernamesToTry)));
        if (!sSnap.empty) {
          const matchedSiswa = sSnap.docs.find(d => String(d.data().password || '').trim() === passwordStr);
          if (matchedSiswa) {
            const s = { ...matchedSiswa.data(), id: matchedSiswa.id } as any;
            const studentUser = {
              id: matchedSiswa.id,
              username: s.username,
              role: 'Siswa',
              nama: s.nama,
              id_siswa: matchedSiswa.id,
              id_kelas: normalizeId(s.id_kelas)
            };
            return await finalizeStudentLogin(studentUser);
          }
        }

        return { success: false, message: 'Akun salah / tidak ditemukan!' };
      }
      
      case 'verify_token': {
        const freshSettings = await this.fetchFreshGlobalSettings();
        const verification = evaluateTokenVerification({
          inputToken: payload.token,
          settings: freshSettings,
          now: Date.now()
        });
        if (verification.valid) {
          return { success: true, data: payload.temp_data };
        }
        return { success: false, message: verification.message || 'Token Salah atau Kedaluwarsa!' };
      }
      
      case 'get_active_token': {
        const atSetRef = doc(db, 'settings', 'global');
        const atSet = await getDoc(atSetRef);
        let currToken = '111111';
        let currExpiry = Date.now() + (10 * 60000);
        if (atSet.exists()) {
          const data = atSet.data();
          if (data.token_expiry && Date.now() >= data.token_expiry) {
            currToken = Math.random().toString(36).substring(2, 8).toUpperCase();
            currExpiry = Date.now() + (10 * 60000);
            await updateDoc(atSetRef, { current_token: currToken, token_expiry: currExpiry });
          } else {
            currToken = data.current_token || currToken;
            currExpiry = data.token_expiry || currExpiry;
          }
        }
        return { success: true, data: { token: currToken, expiry: currExpiry } };
      }
      
      case 'get_dashboard_stats': {
        const [guru, siswa, mapel, kelas, ujian, nilai, progres, logs] = await Promise.all([
          this.getCol('guru'), this.getCol('siswa'), this.getCol('mapel'), this.getCol('kelas'), this.getCol('ujian'), this.getCol('nilai'), this.getCol('progres'), this.getCol('log_aktivitas')
        ]);

        return { 
          success: true, 
          data: computeDashboardStats({ guru, siswa, mapel, kelas, ujian, nilai, progres, logs })
        };
      }

      case 'get_ujian_siswa': {
        const stUj = await this.getCol('ujian');
        const stMapel = await this.getCol('mapel');
        const stNilai = await this.getCol('nilai');
        const stProg = await this.getCol('progres');
        const studentId = normalizeId(payload.id_siswa);
        const studentKelasId = normalizeId(payload.id_kelas);
        
        const exams = stUj.filter((u:any) => normalizeId(u.status) === 'Aktif' && examMatchesClass(u.id_kelas, studentKelasId)).map((u:any) => {
          const examId = normalizeId(u.id);
          const matchedNilai = stNilai.find((n:any) => normalizeId(n.id_ujian) === examId && normalizeId(n.id_siswa) === studentId);
          const matchedProg = stProg.find((pr:any) => normalizeId(pr.id_ujian) === examId && normalizeId(pr.id_siswa) === studentId);
          let statusPengerjaan: 'Selesai' | 'Mengerjakan' | 'Belum Mulai' | 'Terindikasi Curang' | 'Dipaksa Selesai' = 'Belum Mulai';
          if (matchedNilai) {
            statusPengerjaan = (matchedNilai.terindikasi_curang || String(matchedNilai.status || '').toLowerCase().includes('curang'))
              ? 'Terindikasi Curang'
              : isForceFinishedStatus(matchedNilai)
                ? STATUS_DIPAKSA_SELESAI
                : 'Selesai';
          } else if (matchedProg) {
            if (matchedProg.terindikasi_curang || String(matchedProg.status || '').toLowerCase().includes('curang')) {
              statusPengerjaan = 'Terindikasi Curang';
            } else if (isForceFinishedStatus(matchedProg) || matchedProg.force_submit) {
              statusPengerjaan = STATUS_DIPAKSA_SELESAI;
            } else if (matchedProg.status === 'Sedang Mengerjakan') {
              statusPengerjaan = 'Mengerjakan';
            }
          }
          return {
            ...u,
            durasi: Number(u.durasi_menit) || Number(u.durasi) || 0,
            min_kumpul: Number(u.min_kumpul) || 0,
            jml_soal: Number(u.jml_soal) || 0,
            jml_essay: Number(u.jml_essay) || 0,
            jml_opsi: Number(u.jml_opsi) || 4,
            nama_mapel: stMapel.find((m:any) => normalizeId(m.id) === normalizeId(u.id_mapel))?.nama || '-',
            status_pengerjaan: statusPengerjaan,
            pelanggaran: Number(matchedProg?.pelanggaran ?? matchedNilai?.pelanggaran) || 0
          };
        });
        return { success: true, data: exams };
      }
      
      case 'mulai_ujian': {
        const uId = normalizeId(payload.id_ujian);
        const sId = normalizeId(payload.id_siswa);
        if (!uId || !sId) {
          return { success: false, message: 'Data sesi siswa/ujian tidak valid. Silakan login ulang.' };
        }
        const chkNilai = await getDocs(query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId)));
        if (!chkNilai.empty) return { success: false, message: 'Ujian sudah diselesaikan!' };
        
        const qSoals = await getDocs(query(collection(db, 'soal'), where('id_ujian', '==', uId)));
        const qData = qSoals.docs.map(d => {
          const dt = d.data();
          delete dt.jawaban;
          return { id_soal: d.id, ...dt };
        });

        const chkProg = await getDocs(query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId)));
        const targetU2 = await getDoc(doc(db, 'ujian', uId));
        const dtUjian = targetU2.data() || {};
        const mappedUjian = {
          ...dtUjian,
          durasi: Number(dtUjian.durasi_menit) || Number(dtUjian.durasi) || 0,
          min_kumpul: Number(dtUjian.min_kumpul) || 0,
          jml_soal: Number(dtUjian.jml_soal) || 0,
          jml_essay: Number(dtUjian.jml_essay) || 0,
          jml_opsi: Number(dtUjian.jml_opsi) || 4,
        };
        
        let existingJawaban = {};
        let existingPelanggaran = 0;
        let startedAt = Date.now();
        if (chkProg.empty) {
          const total_soal = mappedUjian.jml_soal + mappedUjian.jml_essay;
          await setDoc(doc(db, 'progres', makeProgresDocId(uId, sId)), {
            id_ujian: uId,
            id_siswa: sId,
            status: 'Sedang Mengerjakan',
            terjawab: 0,
            total_soal,
            jawaban_sementara: {},
            pelanggaran: 0,
            terindikasi_curang: false,
            alasan_pelanggaran: '',
            started_at: startedAt,
            updatedAt: startedAt
          }, { merge: true });
        } else {
          const progDoc = chkProg.docs[0];
          const progData = progDoc.data();
          if (progData.terindikasi_curang || String(progData.status || '').toLowerCase().includes('curang')) {
            return { success: false, message: 'Ujian Anda telah dihentikan karena terindikasi curang!' };
          }
          if (isForceFinishedStatus(progData) || progData.force_submit) {
            return { success: false, message: 'Ujian Anda telah diselesaikan paksa oleh Pengawas!' };
          }
          existingJawaban = progData.jawaban_sementara || {};
          existingPelanggaran = Number(progData.pelanggaran) || 0;
          if (typeof progData.started_at === 'number' && Number.isFinite(progData.started_at) && progData.started_at > 0) {
            startedAt = progData.started_at;
          } else {
            // Backfill started_at on existing progres doc so reload/re-entry stays synced
            await updateDoc(doc(db, 'progres', progDoc.id), { started_at: startedAt }).catch(() => {});
          }
        }
        
        return {
          success: true,
          data: {
            ujian: { id: targetU2.id, ...mappedUjian },
            soal: qData,
            jawaban_sementara: existingJawaban,
            pelanggaran: existingPelanggaran,
            started_at: startedAt
          }
        };
      }

      case 'update_terjawab': {
        const uId = normalizeId(payload.id_ujian);
        const sId = normalizeId(payload.id_siswa);
        const pq = await getDocs(query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId)));
        if (!pq.empty) {
          await updateDoc(doc(db, 'progres', pq.docs[0].id), { terjawab: payload.terjawab, updatedAt: Date.now() });
        }
        return { success: true };
      }

      case 'record_violation': {
        const uId = normalizeId(payload.id_ujian);
        const sId = normalizeId(payload.id_siswa);
        if (!uId || !sId) return { success: false, message: 'ID ujian/siswa tidak valid' };
        const vQ = await getDocs(query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId)));
        const violationUpdates: Record<string, any> = {
          pelanggaran: Number(payload.pelanggaran) || 0,
          alasan_pelanggaran: String(payload.alasan_pelanggaran || ''),
          last_violation_at: Date.now(),
          updatedAt: Date.now()
        };
        if (payload.terindikasi_curang) {
          violationUpdates.status = 'Terindikasi Curang';
          violationUpdates.terindikasi_curang = true;
        }
        if (!vQ.empty) {
          await updateDoc(doc(db, 'progres', vQ.docs[0].id), violationUpdates);
        } else {
          const total_soal = await this.resolveExamTotalSoal(uId, payload.total_soal);
          await setDoc(doc(db, 'progres', makeProgresDocId(uId, sId)), {
            id_ujian: uId,
            id_siswa: sId,
            status: payload.terindikasi_curang ? 'Terindikasi Curang' : 'Sedang Mengerjakan',
            terjawab: Number(payload.terjawab) || 0,
            total_soal,
            jawaban_sementara: payload.jawaban || {},
            terindikasi_curang: Boolean(payload.terindikasi_curang),
            started_at: Number(payload.started_at) || Date.now(),
            ...violationUpdates
          }, { merge: true });
        }
        return { success: true };
      }

      case 'force_submit_peserta': {
        const uId = normalizeId(payload.id_ujian);
        const sId = normalizeId(payload.id_siswa);
        if (!uId || !sId) {
          return { success: false, message: 'ID ujian atau siswa tidak valid.' };
        }

        const [fsQ, existingNilaiQ, ujianDoc] = await Promise.all([
          getDocs(query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId))),
          getDocs(query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId))),
          getDoc(doc(db, 'ujian', uId))
        ]);

        // Resolve student's class ID for per-class answer keys (id_kelas === 'ALL')
        let kelasId = normalizeId(payload.id_kelas);
        if (!kelasId) {
          const sDoc = await getDoc(doc(db, 'siswa', sId));
          if (sDoc.exists()) {
            kelasId = normalizeId(sDoc.data()?.id_kelas);
          } else {
            const allSiswa = await this.getCol('siswa');
            const matchedSiswa = allSiswa.find(
              (s: any) =>
                normalizeId(s.id) === sId ||
                normalizeId(s.username) === sId ||
                normalizeId(s.nis) === sId
            );
            if (matchedSiswa) kelasId = normalizeId(matchedSiswa.id_kelas);
          }
        }

        const progresDocsData = fsQ.docs.map((d) => ({ id: d.id, ...d.data() }));
        const existingNilaiDoc = !existingNilaiQ.empty ? existingNilaiQ.docs[0] : null;
        const existingNilaiData = existingNilaiDoc ? existingNilaiDoc.data() : null;
        const ujianData = ujianDoc.exists() ? ujianDoc.data() : null;

        const forceResult = buildForceFinishPayloads({
          idUjian: uId,
          idSiswa: sId,
          kelasId,
          ujianData,
          progresDocs: progresDocsData,
          existingNilaiData,
          now: Date.now()
        });

        // 1. Immediately save/update graded answers into `nilai` so they appear in Nilai Akhir & Rekap Nilai
        if (existingNilaiDoc) {
          await updateDoc(doc(db, 'nilai', existingNilaiDoc.id), forceResult.nilaiDocPayload);
        } else {
          await setDoc(doc(collection(db, 'nilai')), forceResult.nilaiDocPayload);
        }

        // 2. Immediately update all matching `progres` docs to status `Dipaksa Selesai`
        if (!fsQ.empty) {
          await Promise.all(
            fsQ.docs.map((d) =>
              updateDoc(doc(db, 'progres', d.id), forceResult.progresUpdatePayload)
            )
          );
        } else {
          await setDoc(
            doc(db, 'progres', makeProgresDocId(uId, sId)),
            forceResult.progresUpdatePayload,
            { merge: true }
          );
        }

        return {
          success: true,
          data: {
            status: forceResult.finalStatus,
            terjawab: forceResult.terjawab,
            nilai_asli: forceResult.nilaiAsli
          }
        };
      }

      case 'buka_akses_ujian': {
        const uId = normalizeId(payload.id_ujian);
        const sId = normalizeId(payload.id_siswa);
        if (!uId || !sId) {
          return { success: false, message: 'ID ujian atau siswa tidak valid.' };
        }

        const [progQ, nilaiQ, ujianDoc] = await Promise.all([
          getDocs(query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId))),
          getDocs(query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId))),
          getDoc(doc(db, 'ujian', uId))
        ]);

        const progresDocsData = progQ.docs.map((d) => ({ id: d.id, ...d.data() }));
        const nilaiDocsData = nilaiQ.docs.map((d) => ({ id: d.id, ...d.data() }));
        const ujianData = ujianDoc.exists() ? ujianDoc.data() : null;

        const reopenResult = buildReopenExamPayload({
          idUjian: uId,
          idSiswa: sId,
          ujianData,
          progresDocs: progresDocsData,
          nilaiDocs: nilaiDocsData,
          now: Date.now()
        });

        // 1. Write restored `progres` FIRST with all preserved answers & clean status before deleting locked `nilai`
        if (!progQ.empty) {
          await Promise.all(
            progQ.docs.map((d) =>
              updateDoc(doc(db, 'progres', d.id), reopenResult.progresRestorePayload)
            )
          );
        } else {
          await setDoc(
            doc(db, 'progres', makeProgresDocId(uId, sId)),
            reopenResult.progresRestorePayload,
            { merge: true }
          );
        }

        // 2. Delete cheating-locked `nilai` doc(s) so student can re-enter and continue without losing answers
        if (!nilaiQ.empty) {
          await Promise.all(nilaiQ.docs.map((d) => deleteDoc(doc(db, 'nilai', d.id))));
        }

        return {
          success: true,
          data: {
            status: 'Sedang Mengerjakan',
            terjawab: reopenResult.terjawab,
            total_soal: reopenResult.totalSoal
          }
        };
      }

      case 'check_progres_status': {
        const uId = normalizeId(payload.id_ujian);
        const sId = normalizeId(payload.id_siswa);
        if (!uId || !sId) return { success: true, force_submit: false };
        const cpQ = await getDocs(query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId)));
        if (!cpQ.empty) {
          const isForced = cpQ.docs.some((d) => {
            const pd = d.data();
            return Boolean(pd.force_submit || isForceFinishedStatus(pd));
          });
          if (isForced) {
            return { success: true, force_submit: true };
          }
          return { success: true, force_submit: false };
        }
        // Auto-heal missing progres doc if student is actively inside ExamRoom and hasn't submitted yet
        if (payload.total_soal !== undefined) {
          const doneCheck = await getDocs(query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId)));
          if (doneCheck.empty) {
            const total_soal = await this.resolveExamTotalSoal(uId, Number(payload.total_soal));
            await setDoc(doc(db, 'progres', makeProgresDocId(uId, sId)), {
              id_ujian: uId,
              id_siswa: sId,
              status: 'Sedang Mengerjakan',
              terjawab: Number(payload.terjawab) || 0,
              total_soal,
              jawaban_sementara: payload.jawaban || {},
              pelanggaran: Number(payload.pelanggaran) || 0,
              terindikasi_curang: false,
              alasan_pelanggaran: '',
              started_at: Number(payload.started_at) || Date.now(),
              updatedAt: Date.now()
            }, { merge: true });
          } else if (doneCheck.docs.some((d) => isForceFinishedStatus(d.data()))) {
            return { success: true, force_submit: true };
          }
        }
        return { success: true, force_submit: false };
      }

      case 'sync_progres': {
        const uId = normalizeId(payload.id_ujian);
        const sId = normalizeId(payload.id_siswa);
        if (!uId || !sId) return { success: false, message: 'ID ujian/siswa tidak valid' };
        const cq = await getDocs(query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId)));
        if (!cq.empty) {
          const isForced = cq.docs.some((d) => {
            const pd = d.data();
            return Boolean(pd.force_submit || isForceFinishedStatus(pd));
          });
          if (isForced) {
            return { success: true, force_submit: true };
          }
          const progDoc = cq.docs[0];
          const progData = progDoc.data();
          const updates: any = { updatedAt: Date.now() };
          if (payload.terjawab !== undefined) updates.terjawab = payload.terjawab;
          if (payload.jawaban !== undefined) updates.jawaban_sementara = payload.jawaban;
          if (!progData.total_soal && payload.total_soal) updates.total_soal = Number(payload.total_soal);
          if (!progData.started_at && payload.started_at) updates.started_at = Number(payload.started_at);
          await updateDoc(doc(db, 'progres', progDoc.id), updates);
        } else {
          // Auto-heal: recreate missing progres record so student always appears in Live Monitor
          const doneCheck = await getDocs(query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId)));
          if (doneCheck.empty) {
            const total_soal = await this.resolveExamTotalSoal(uId, Number(payload.total_soal));
            await setDoc(doc(db, 'progres', makeProgresDocId(uId, sId)), {
              id_ujian: uId,
              id_siswa: sId,
              status: 'Sedang Mengerjakan',
              terjawab: Number(payload.terjawab) || 0,
              total_soal,
              jawaban_sementara: payload.jawaban || {},
              pelanggaran: Number(payload.pelanggaran) || 0,
              terindikasi_curang: false,
              alasan_pelanggaran: '',
              started_at: Number(payload.started_at) || Date.now(),
              updatedAt: Date.now()
            }, { merge: true });
          } else if (doneCheck.docs.some((d) => isForceFinishedStatus(d.data()))) {
            return { success: true, force_submit: true };
          }
        }
        return { success: true, force_submit: false };
      }

      case 'submit_ujian': {
        const uId = normalizeId(payload.id_ujian);
        const sId = normalizeId(payload.id_siswa);
        const [existingNilaiQ, existingProgQ, ujianDoc] = await Promise.all([
          getDocs(query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId))),
          getDocs(query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId))),
          getDoc(doc(db, 'ujian', uId))
        ]);
        const isCheating = Boolean(payload.terindikasi_curang);
        const isForceSubmitted =
          Boolean(payload.dipaksa_selesai) ||
          existingNilaiQ.docs.some((d) => isForceFinishedStatus(d.data())) ||
          existingProgQ.docs.some((d) => Boolean(d.data().force_submit || isForceFinishedStatus(d.data())));
        const pelanggaranCount = Number(payload.pelanggaran) || 0;
        const alasanPelanggaran = String(payload.alasan_pelanggaran || '');

        // When proctor force-finished (or client is flushing last-second answers on force_submit),
        // merge all answers cleanly, re-grade into `nilai`, and keep status `Dipaksa Selesai`.
        if (isForceSubmitted && !isCheating) {
          const existingNilaiDoc = !existingNilaiQ.empty ? existingNilaiQ.docs[0] : null;
          const forceResult = buildForceFinishPayloads({
            idUjian: uId,
            idSiswa: sId,
            kelasId: payload.id_kelas,
            ujianData: ujianDoc.exists() ? ujianDoc.data() : null,
            progresDocs: existingProgQ.docs.map((d) => ({ id: d.id, ...d.data() })),
            existingNilaiData: existingNilaiDoc ? existingNilaiDoc.data() : null,
            clientAnswers: payload.jawaban || {},
            now: Date.now()
          });

          if (existingNilaiDoc) {
            await updateDoc(doc(db, 'nilai', existingNilaiDoc.id), forceResult.nilaiDocPayload);
          } else {
            await setDoc(doc(collection(db, 'nilai')), forceResult.nilaiDocPayload);
          }

          if (!existingProgQ.empty) {
            await Promise.all(
              existingProgQ.docs.map((d) =>
                updateDoc(doc(db, 'progres', d.id), forceResult.progresUpdatePayload)
              )
            );
          } else {
            await setDoc(
              doc(db, 'progres', makeProgresDocId(uId, sId)),
              forceResult.progresUpdatePayload,
              { merge: true }
            );
          }

          return {
            success: true,
            message: 'Ujian diselesaikan paksa oleh Pengawas. Seluruh jawaban tersimpan telah dikirim!'
          };
        }

        const finalStatus = isCheating ? 'Terindikasi Curang' : 'Selesai';
        const answeredCountOnSubmit = Object.values(payload.jawaban || {}).filter(
          (v: any) => typeof v === 'string' && v.trim() !== ''
        ).length;

        const upsertFinalProgres = async (totalSoalHint?: number) => {
          if (!existingProgQ.empty) {
            await Promise.all(
              existingProgQ.docs.map((d) =>
                updateDoc(doc(db, 'progres', d.id), {
                  status: finalStatus,
                  terjawab: answeredCountOnSubmit,
                  jawaban_sementara: payload.jawaban || {},
                  terindikasi_curang: isCheating,
                  pelanggaran: pelanggaranCount,
                  alasan_pelanggaran: alasanPelanggaran,
                  updatedAt: Date.now()
                })
              )
            );
          } else {
            const total_soal = await this.resolveExamTotalSoal(uId, totalSoalHint);
            await setDoc(doc(db, 'progres', makeProgresDocId(uId, sId)), {
              id_ujian: uId,
              id_siswa: sId,
              status: finalStatus,
              terjawab: answeredCountOnSubmit,
              total_soal,
              jawaban_sementara: payload.jawaban || {},
              terindikasi_curang: isCheating,
              pelanggaran: pelanggaranCount,
              alasan_pelanggaran: alasanPelanggaran,
              updatedAt: Date.now()
            }, { merge: true });
          }
        };

        if (!existingNilaiQ.empty) {
          if (isCheating) {
            await updateDoc(doc(db, 'nilai', existingNilaiQ.docs[0].id), {
              status: 'Terindikasi Curang',
              terindikasi_curang: true,
              pelanggaran: pelanggaranCount,
              alasan_pelanggaran: alasanPelanggaran
            });
          }
          await upsertFinalProgres();
          return { success: true, message: 'Lembar Jawaban Berhasil Terkirim!' };
        }

        let kunciJawaban: Record<string, string> = {};
        let bobotJawaban: Record<string, number> = {};
        let jenisSoalMap: Record<string, JenisSoal> = {};
        let jml_soal_pg = 0;
        let total_soal_ujian = 0;
        
        if (ujianDoc.exists()) {
          const uData = ujianDoc.data();
          const kelasId = normalizeId(payload.id_kelas);
          if (isExamMultiClass(uData.id_kelas) && kelasId && uData.kunci_jawaban_kelas?.[kelasId]) {
            kunciJawaban = uData.kunci_jawaban_kelas[kelasId] || {};
            bobotJawaban = uData.bobot_jawaban_kelas?.[kelasId] || {};
            jenisSoalMap = uData.jenis_soal_kelas?.[kelasId] || {};
          } else {
            kunciJawaban = uData.kunci_jawaban || {};
            bobotJawaban = uData.bobot_jawaban || {};
            jenisSoalMap = uData.jenis_soal || {};
          }
          jml_soal_pg = Number(uData.jml_soal) || 0;
          total_soal_ujian = jml_soal_pg + (Number(uData.jml_essay) || 0);
        }
        
        const { benarPg: bn, score } = gradeObjectiveAnswers({
          jawaban: payload.jawaban || {},
          kunciJawaban,
          bobotJawaban,
          jenisSoalMap,
          jmlSoal: jml_soal_pg
        });
        
        await setDoc(doc(collection(db, 'nilai')), {
          id_ujian: uId,
          id_siswa: sId,
          nilai_pg: score,
          nilai_asli: score,
          benar_pg: bn,
          nilai_katrol: 0,
          status: finalStatus,
          terindikasi_curang: isCheating,
          pelanggaran: pelanggaranCount,
          alasan_pelanggaran: alasanPelanggaran,
          jawaban_essay: JSON.stringify(payload.jawaban),
          status_koreksi: payload.jml_essay > 0 ? 'Belum Dikoreksi' : 'Tidak Ada Essay',
          createdAt: Date.now()
        });
        
        await upsertFinalProgres(total_soal_ujian);
        return { success: true, message: isCheating ? 'Ujian dihentikan otomatis: Terindikasi Curang!' : 'Lembar Jawaban Berhasil Terkirim!' };
      }

      case 'get_kelas': return { success: true, data: await this.getCol('kelas') };
      case 'get_mapel': return { success: true, data: await this.getCol('mapel') };
      case 'get_guru': return { success: true, data: await this.getCol('guru') };
      case 'get_siswa': return { success: true, data: await this.getCol('siswa') };
      case 'get_ujian': return { success: true, data: await this.getCol('ujian') };
      case 'get_all_cp': return { success: true, data: await this.getCol('capaian_pembelajaran') };
      case 'get_rekap': return { success: true, data: await this.getCol('nilai') };
      case 'get_progres': return { success: true, data: await this.getCol('progres') };
      case 'get_koreksi_list': 
          const kl = await getDocs(query(collection(db, 'nilai'), where('status_koreksi','==','Belum Dikoreksi')));
          return { success: true, data: kl.docs.map(d => ({id:d.id, ...d.data()})) };
      case 'get_bank_soal': return { success: true, data: await this.getCol('soal') };

      default:
        return { success: false, message: `Action ${action} not implemented in Firestore.` };
      }
    } catch (error: any) {
      console.error("Firestore call failed:", error);
      let msg = error.message || 'Database error occurred';
      if (error.code === 'resource-exhausted' || msg.includes('Quota limit exceeded')) {
         msg = "Error: Quota server harian telah habis. Silakan coba kembali besok atau hubungi administrator.";
      }
      return { success: false, message: msg };
    }
  }
}

export const api = new FirestoreAPI();

