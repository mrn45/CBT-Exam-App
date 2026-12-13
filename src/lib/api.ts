import { User, Ujian, Settings, DashboardStats } from '../types';
import { db, ACTIVE_FIREBASE_CONFIG, OperationType, handleFirestoreError } from './firebase';
import {
  collection,
  doc,
  deleteDoc,
  getDocs,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  writeBatch,
  query,
  where,
  onSnapshot,
  orderBy,
  limit,
  Query,
} from 'firebase/firestore';
import { gradeObjectiveAnswers, JenisSoal } from './questionTypes';
import { computeDashboardStats, makeProgresDocId, normalizeId } from './examMonitoring';
import {
  buildForceFinishPayloads,
  buildReopenExamPayload,
  isForceFinishedStatus,
  STATUS_DIPAKSA_SELESAI,
} from './forceFinish';
import {
  isTokenFeatureEnabled,
  isKatrolFeatureEnabled,
  shouldRequireStudentToken,
  evaluateTokenVerification,
  sanitizeSettingsPayload,
} from './tokenSettings';
import { examMatchesClass, isExamMultiClass } from './examClasses';
import { safeLocalStorageGet, safeLocalStorageSet } from './browserCompat';

// SEEDER DATA (minimal bootstrap admin + global settings when DB is empty)
const mockSettings: Settings = {
  appName: 'CBT SMART APP',
  adminName: 'Ahmad Hanafi',
  current_token: 'A1B2C3',
  token_expiry: Date.now() + 300000,
  namaSekolah: 'SMP Islam Assyafiiyah',
  auto_katrol_kkm: true,
  logo_instansi: '',
  fitur_katrol: true,
};
const mockUsers = [{ id: 'U1', username: 'admin', password: '51001n', role: 'Admin', nama: 'Administrator' }];

const SEED_STORAGE_KEY = `cbt_seeded_v2_${ACTIVE_FIREBASE_CONFIG.firestoreDatabaseId || 'default'}`;
let seedChecked = false;
let seedInFlight: Promise<void> | null = null;

function isPermissionDeniedError(error: any): boolean {
  const msg = String(error?.message || '');
  return error?.code === 'permission-denied' || /Missing or insufficient permissions/i.test(msg);
}

/**
 * Quota-efficient bootstrap check:
 * Reads at most 2 single documents (`settings/global` and `users/U1`) instead of scanning
 * the entire `users` collection, and caches the verified flag locally per databaseId.
 */
async function ensureSeeded(): Promise<void> {
  if (seedChecked) return;
  if (safeLocalStorageGet(SEED_STORAGE_KEY) === '1') {
    seedChecked = true;
    return;
  }
  if (seedInFlight) return seedInFlight;

  seedInFlight = (async () => {
    try {
      const [globalSnap, u1Snap] = await Promise.all([
        getDoc(doc(db, 'settings', 'global')),
        getDoc(doc(db, 'users', 'U1')),
      ]);

      if (globalSnap.exists() && u1Snap.exists()) {
        seedChecked = true;
        safeLocalStorageSet(SEED_STORAGE_KEY, '1');
        return;
      }

      const anyUserSnap = await getDocs(query(collection(db, 'users'), limit(1)));
      if (anyUserSnap.empty) {
        const b = writeBatch(db);
        if (!globalSnap.exists()) {
          b.set(doc(db, 'settings', 'global'), mockSettings);
        }
        mockUsers.forEach((u) => b.set(doc(db, 'users', u.id), u));
        await b.commit();
      } else if (!globalSnap.exists()) {
        await setDoc(doc(db, 'settings', 'global'), mockSettings, { merge: true });
      }

      seedChecked = true;
      safeLocalStorageSet(SEED_STORAGE_KEY, '1');
    } catch (e: any) {
      if (isPermissionDeniedError(e)) {
        handleFirestoreError(e, OperationType.GET, 'settings/global');
      }
      console.warn('Seeding check skipped or delayed:', e);
    } finally {
      seedInFlight = null;
    }
  })();

  return seedInFlight;
}

const CACHE_TTL_BY_COL: Record<string, number> = {
  kelas: 60_000,
  mapel: 60_000,
  guru: 45_000,
  siswa: 45_000,
  ujian: 30_000,
  capaian_pembelajaran: 45_000,
  soal: 45_000,
};

const QUERY_LIMIT_BY_COL: Record<string, number> = {
  kelas: 500,
  mapel: 500,
  guru: 500,
  siswa: 3000,
  ujian: 1000,
  capaian_pembelajaran: 2000,
  soal: 3000,
  nilai: 3000,
  progres: 3000,
  log_aktivitas: 250,
};

interface CacheEntry {
  data: any[];
  fetchedAt: number;
}

class FirestoreAPI {
  private colCache = new Map<string, CacheEntry>();
  private inflightCols = new Map<string, Promise<any[]>>();
  private knownProgresDocs = new Set<string>();
  private lastSyncSignatures = new Map<string, string>();
  private settingsCache: { data: Settings; fetchedAt: number } | null = null;

  invalidateCache(colName?: string): void {
    if (colName) {
      this.colCache.delete(colName);
    } else {
      this.colCache.clear();
      this.settingsCache = null;
      this.knownProgresDocs.clear();
      this.lastSyncSignatures.clear();
    }
  }

  private buildBoundedCollectionQuery(colName: string): Query {
    const colLimit = QUERY_LIMIT_BY_COL[colName] || 2000;
    if (colName === 'log_aktivitas') {
      return query(collection(db, colName), orderBy('timestamp', 'desc'), limit(colLimit));
    }
    return query(collection(db, colName), limit(colLimit));
  }

  async getCol(path: string, options?: { force?: boolean }): Promise<any[]> {
    const ttl = CACHE_TTL_BY_COL[path] || 0;
    if (!options?.force && ttl > 0) {
      const cached = this.colCache.get(path);
      if (cached && Date.now() - cached.fetchedAt < ttl) {
        return cached.data;
      }
    }

    if (!options?.force) {
      const inflight = this.inflightCols.get(path);
      if (inflight) return inflight;
    }

    const req = (async () => {
      try {
        const snap = await getDocs(this.buildBoundedCollectionQuery(path));
        const rows = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        if (ttl > 0) {
          this.colCache.set(path, { data: rows, fetchedAt: Date.now() });
        }
        return rows;
      } catch (err: any) {
        if (isPermissionDeniedError(err)) {
          handleFirestoreError(err, OperationType.LIST, path);
        }
        throw err;
      } finally {
        this.inflightCols.delete(path);
      }
    })();

    this.inflightCols.set(path, req);
    return req;
  }

  private async resolveExamTotalSoal(idUjian: string, fallbackTotal?: number): Promise<number> {
    if (typeof fallbackTotal === 'number' && fallbackTotal > 0) return fallbackTotal;
    const cachedExams = this.colCache.get('ujian')?.data;
    const cachedExam = cachedExams?.find((u: any) => normalizeId(u.id) === idUjian);
    if (cachedExam) {
      return (Number(cachedExam.jml_soal) || 0) + (Number(cachedExam.jml_essay) || 0);
    }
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
      const data = serverSnap.exists() ? (serverSnap.data() as Settings) : null;
      if (data) this.settingsCache = { data, fetchedAt: Date.now() };
      return data;
    } catch (err: any) {
      if (isPermissionDeniedError(err)) {
        handleFirestoreError(err, OperationType.GET, 'settings/global');
      }
      try {
        const cachedSnap = await getDoc(ref);
        const data = cachedSnap.exists() ? (cachedSnap.data() as Settings) : null;
        if (data) this.settingsCache = { data, fetchedAt: Date.now() };
        return data;
      } catch {
        return this.settingsCache?.data || null;
      }
    }
  }

  private async findProgresDocs(uId: string, sId: string): Promise<Array<{ id: string; data: any }>> {
    const canonicalId = makeProgresDocId(uId, sId);
    const canonicalSnap = await getDoc(doc(db, 'progres', canonicalId));
    if (canonicalSnap.exists()) {
      this.knownProgresDocs.add(canonicalId);
      return [{ id: canonicalSnap.id, data: canonicalSnap.data() }];
    }
    const qSnap = await getDocs(
      query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
    );
    return qSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
  }

  async subscribe(action: string, payload: any, cb: (data: any) => void) {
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
      const q = this.buildBoundedCollectionQuery(colName);
      return onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
          if (CACHE_TTL_BY_COL[colName]) {
            this.colCache.set(colName, { data: rows, fetchedAt: Date.now() });
          }
          cb(rows);
        },
        (err) => {
          if (isPermissionDeniedError(err)) {
            handleFirestoreError(err, OperationType.LIST, colName);
          }
          console.warn('Snapshot error:', err);
        }
      );
    }

    if (action === 'get_dashboard_stats') {
      // Quota optimization: fetch static/low-churn collections once (using TTL cache)
      // and attach real-time listeners ONLY to live exam collections (`progres` & `nilai`),
      // debounced to prevent rapid bursts of recalculations.
      const state: any = {
        guru: [],
        siswa: [],
        mapel: [],
        kelas: [],
        ujian: [],
        nilai: [],
        progres: [],
        log_aktivitas: [],
      };
      let disposed = false;
      let notifyTimer: ReturnType<typeof setTimeout> | null = null;
      let staticLoaded = false;

      const emitNow = () => {
        if (disposed || !staticLoaded) return;
        cb(
          computeDashboardStats({
            guru: state.guru,
            siswa: state.siswa,
            mapel: state.mapel,
            kelas: state.kelas,
            ujian: state.ujian,
            nilai: state.nilai,
            progres: state.progres,
            logs: state.log_aktivitas,
          })
        );
      };

      const scheduleNotify = () => {
        if (disposed || !staticLoaded) return;
        if (notifyTimer !== null) clearTimeout(notifyTimer);
        notifyTimer = setTimeout(emitNow, 600);
      };

      Promise.all([
        this.getCol('guru'),
        this.getCol('siswa'),
        this.getCol('mapel'),
        this.getCol('kelas'),
        this.getCol('ujian'),
        this.getCol('log_aktivitas'),
      ])
        .then(([guru, siswa, mapel, kelas, ujian, logs]) => {
          if (disposed) return;
          state.guru = guru;
          state.siswa = siswa;
          state.mapel = mapel;
          state.kelas = kelas;
          state.ujian = ujian;
          state.log_aktivitas = logs;
          staticLoaded = true;
          emitNow();
        })
        .catch((err) => console.warn('Dashboard static load error:', err));

      const unsubs = [
        onSnapshot(
          this.buildBoundedCollectionQuery('progres'),
          (snap) => {
            state.progres = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
            scheduleNotify();
          },
          (err) => {
            if (isPermissionDeniedError(err)) handleFirestoreError(err, OperationType.LIST, 'progres');
            console.warn('Snapshot error (stats/progres):', err);
          }
        ),
        onSnapshot(
          this.buildBoundedCollectionQuery('nilai'),
          (snap) => {
            state.nilai = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
            scheduleNotify();
          },
          (err) => {
            if (isPermissionDeniedError(err)) handleFirestoreError(err, OperationType.LIST, 'nilai');
            console.warn('Snapshot error (stats/nilai):', err);
          }
        ),
      ];

      return () => {
        disposed = true;
        if (notifyTimer !== null) clearTimeout(notifyTimer);
        unsubs.forEach((u) => u());
      };
    }

    if (action === 'get_ujian_siswa') {
      // Quota optimization: scope listeners strictly to active exams + THIS student's progres/nilai,
      // and assemble the student's exam list in memory without calling `getCol('nilai'|'progres')`.
      const sId = normalizeId(payload?.id_siswa);
      const studentKelasId = normalizeId(payload?.id_kelas);
      let activeExams: any[] = [];
      let myProgres: any[] = [];
      let myNilai: any[] = [];
      let mapelList: any[] = [];
      let disposed = false;
      let emitTimer: ReturnType<typeof setTimeout> | null = null;

      this.getCol('mapel')
        .then((rows) => {
          if (!disposed) {
            mapelList = rows;
            scheduleBuild();
          }
        })
        .catch(() => {});

      const buildAndEmit = () => {
        if (disposed) return;
        const mapped = activeExams
          .filter((u: any) => examMatchesClass(u.id_kelas, studentKelasId))
          .map((u: any) => {
            const examId = normalizeId(u.id);
            const matchedNilai = myNilai.find((n: any) => normalizeId(n.id_ujian) === examId);
            const matchedProg = myProgres.find((pr: any) => normalizeId(pr.id_ujian) === examId);
            let statusPengerjaan: 'Selesai' | 'Mengerjakan' | 'Belum Mulai' | 'Terindikasi Curang' | 'Dipaksa Selesai' =
              'Belum Mulai';
            if (matchedNilai) {
              statusPengerjaan =
                matchedNilai.terindikasi_curang ||
                String(matchedNilai.status || '')
                  .toLowerCase()
                  .includes('curang')
                  ? 'Terindikasi Curang'
                  : isForceFinishedStatus(matchedNilai)
                    ? STATUS_DIPAKSA_SELESAI
                    : 'Selesai';
            } else if (matchedProg) {
              if (
                matchedProg.terindikasi_curang ||
                String(matchedProg.status || '')
                  .toLowerCase()
                  .includes('curang')
              ) {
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
              nama_mapel: mapelList.find((m: any) => normalizeId(m.id) === normalizeId(u.id_mapel))?.nama || '-',
              status_pengerjaan: statusPengerjaan,
              pelanggaran: Number(matchedProg?.pelanggaran ?? matchedNilai?.pelanggaran) || 0,
            };
          });
        cb(mapped);
      };

      const scheduleBuild = () => {
        if (disposed) return;
        if (emitTimer !== null) clearTimeout(emitTimer);
        emitTimer = setTimeout(buildAndEmit, 60);
      };

      const unsubs: Array<() => void> = [
        onSnapshot(
          query(collection(db, 'ujian'), where('status', '==', 'Aktif'), limit(200)),
          (snap) => {
            activeExams = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
            scheduleBuild();
          },
          (err) => {
            if (isPermissionDeniedError(err)) handleFirestoreError(err, OperationType.LIST, 'ujian');
            console.warn('Snapshot error (ujian_siswa/ujian):', err);
          }
        ),
      ];

      if (sId) {
        unsubs.push(
          onSnapshot(
            query(collection(db, 'progres'), where('id_siswa', '==', sId), limit(100)),
            (snap) => {
              myProgres = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
              scheduleBuild();
            },
            (err) => {
              if (isPermissionDeniedError(err)) handleFirestoreError(err, OperationType.LIST, 'progres');
              console.warn('Snapshot error (ujian_siswa/progres):', err);
            }
          ),
          onSnapshot(
            query(collection(db, 'nilai'), where('id_siswa', '==', sId), limit(100)),
            (snap) => {
              myNilai = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
              scheduleBuild();
            },
            (err) => {
              if (isPermissionDeniedError(err)) handleFirestoreError(err, OperationType.LIST, 'nilai');
              console.warn('Snapshot error (ujian_siswa/nilai):', err);
            }
          )
        );
      }

      return () => {
        disposed = true;
        if (emitTimer !== null) clearTimeout(emitTimer);
        unsubs.forEach((u) => u());
      };
    }

    if (action === 'get_progres_doc') {
      const uId = normalizeId(payload?.id_ujian);
      const sId = normalizeId(payload?.id_siswa);
      if (!uId || !sId) return () => {};
      const canonicalId = makeProgresDocId(uId, sId);
      return onSnapshot(
        doc(db, 'progres', canonicalId),
        (snap) => {
          if (snap.exists()) {
            this.knownProgresDocs.add(canonicalId);
            cb({ id: snap.id, ...snap.data() });
          } else {
            cb(null);
          }
        },
        (err) => {
          if (isPermissionDeniedError(err)) {
            handleFirestoreError(err, OperationType.GET, `progres/${canonicalId}`);
          }
          console.warn('Snapshot error (progres_doc):', err);
        }
      );
    }

    if (action === 'get_settings') {
      return onSnapshot(
        doc(db, 'settings', 'global'),
        (snap) => {
          const data = snap.exists() ? (snap.data() as Settings) : mockSettings;
          this.settingsCache = { data, fetchedAt: Date.now() };
          cb(data);
        },
        (err) => {
          if (isPermissionDeniedError(err)) {
            handleFirestoreError(err, OperationType.GET, 'settings/global');
          }
          console.warn('Snapshot error (settings):', err);
        }
      );
    }

    // fallback
    this.call(action, payload)
      .then((r) => cb(r.data))
      .catch(() => {});
    return () => {};
  }

  async call(
    action: string,
    payload: any = {}
  ): Promise<{
    success: boolean;
    data?: any;
    message?: string;
    require_token?: boolean;
    temp_data?: any;
    force_submit?: boolean;
  }> {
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
          this.settingsCache = null;
          return { success: true, message: 'Settings saved' };
        }

        case 'set_fitur_token': {
          const enabled = isTokenFeatureEnabled({ fitur_token: payload.fitur_token });
          await setDoc(
            doc(db, 'settings', 'global'),
            { fitur_token: enabled, updatedAt: Date.now() },
            { merge: true }
          );
          this.settingsCache = null;
          return { success: true, data: { fitur_token: enabled } };
        }

        case 'set_fitur_katrol': {
          const enabled = isKatrolFeatureEnabled({ fitur_katrol: payload.fitur_katrol });
          await setDoc(
            doc(db, 'settings', 'global'),
            { fitur_katrol: enabled, updatedAt: Date.now() },
            { merge: true }
          );
          this.settingsCache = null;
          return { success: true, data: { fitur_katrol: enabled } };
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
            institusi: payload.institusi,
            created_at: new Date().toISOString(),
          });
          return { success: true, message: 'Admin dan database berhasil diprovisikan' };

        case 'add_activity_log': {
          const safeIdUser = String(payload.id_user || payload.username || 'system').trim().slice(0, 120) || 'system';
          const safeNamaUser = String(payload.nama_user || payload.username || 'Pengguna').trim().slice(0, 200) || 'Pengguna';
          const safeRole = String(payload.role || 'System').trim().slice(0, 40) || 'System';
          const safeAktivitas = String(payload.aktivitas || '-').trim().slice(0, 2000) || '-';
          await setDoc(doc(collection(db, 'log_aktivitas')), {
            id_user: safeIdUser,
            nama_user: safeNamaUser,
            role: safeRole,
            aktivitas: safeAktivitas,
            timestamp: Date.now(),
          });
          return { success: true };
        }

        case 'get_admins': {
          const adminSnap = await getDocs(query(collection(db, 'users'), where('role', '==', 'Admin'), limit(100)));
          return { success: true, data: adminSnap.docs.map((g) => ({ id: g.id, ...g.data() })) };
        }

        case 'delete_admin': {
          const targetAdmin = await getDoc(doc(db, 'users', payload.id));
          if (targetAdmin.exists()) {
            const institusi = targetAdmin.data().institusi;
            if (institusi) {
              const tUsers = await getDocs(query(collection(db, 'users'), where('institusi', '==', institusi)));
              for (const u of tUsers.docs) {
                await deleteDoc(doc(db, 'users', u.id));
              }
              const collectionsToDelete = ['guru', 'siswa', 'kelas', 'mapel', 'ujian', 'soal', 'nilai', 'progres'];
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
          this.invalidateCache();
          return { success: true, message: 'Admin dan seluruh datanya berhasil dihapus' };
        }

        case 'force_new_token': {
          const newToken = Math.random().toString(36).substring(2, 8).toUpperCase();
          const newExpiry = Date.now() + 10 * 60000;
          await updateDoc(doc(db, 'settings', 'global'), { current_token: newToken, token_expiry: newExpiry });
          this.settingsCache = null;
          return { success: true, data: { token: newToken, expiry: newExpiry } };
        }

        case 'login': {
          const usernameStr = String(payload.username || '').trim();
          const passwordStr = String(payload.password || '').trim();
          if (!usernameStr || !passwordStr) {
            return { success: false, message: 'Username dan password wajib diisi!' };
          }
          const usernameNum = Number(usernameStr);
          const usernamesToTry = !Number.isFinite(usernameNum) ? [usernameStr] : [usernameStr, usernameNum];

          const finalizeStudentLogin = async (studentUser: any) => {
            const freshSettings = await this.fetchFreshGlobalSettings();
            const requireToken = shouldRequireStudentToken({
              role: studentUser.role || 'Siswa',
              settings: freshSettings,
            });
            if (requireToken) {
              return { success: true, require_token: true, temp_data: studentUser };
            }
            return { success: true, data: studentUser };
          };

          const uSnap = await getDocs(
            query(collection(db, 'users'), where('username', 'in', usernamesToTry), limit(5))
          );
          if (!uSnap.empty) {
            const matchedUser = uSnap.docs.find((d) => String(d.data().password || '').trim() === passwordStr);
            if (matchedUser) {
              const u: any = { id: matchedUser.id, ...matchedUser.data() };
              if (String(u.role || '').trim().toLowerCase() === 'siswa') {
                const sSnap = await getDocs(
                  query(collection(db, 'siswa'), where('username', 'in', usernamesToTry), limit(5))
                );
                if (!sSnap.empty) {
                  const s: any = sSnap.docs[0].data();
                  const canonicalStudentId = sSnap.docs[0].id;
                  const studentUser = {
                    ...u,
                    role: 'Siswa',
                    id: canonicalStudentId,
                    id_siswa: canonicalStudentId,
                    id_kelas: normalizeId(s.id_kelas),
                  };
                  return await finalizeStudentLogin(studentUser);
                }
                return await finalizeStudentLogin({
                  ...u,
                  role: 'Siswa',
                  id_siswa: u.id_siswa || u.id,
                  id_kelas: normalizeId(u.id_kelas),
                });
              }
              if (u.role === 'Pengawas') {
                const gSnap = await getDocs(
                  query(collection(db, 'guru'), where('username', 'in', usernamesToTry), limit(5))
                );
                if (!gSnap.empty) {
                  const g: any = { ...gSnap.docs[0].data(), id: gSnap.docs[0].id };
                  u.mengajar = g.mengajar;
                  u.id = g.id;
                }
              }
              return { success: true, data: u };
            }
          }

          // Check Guru
          const gSnap = await getDocs(
            query(collection(db, 'guru'), where('username', 'in', usernamesToTry), limit(5))
          );
          if (!gSnap.empty) {
            const matchedGuru = gSnap.docs.find((d) => String(d.data().password || '').trim() === passwordStr);
            if (matchedGuru) {
              const g = { ...matchedGuru.data(), id: matchedGuru.id } as any;
              return {
                success: true,
                data: { id: g.id, username: g.username, role: 'Pengawas', nama: g.nama, mengajar: g.mengajar },
              };
            }
          }

          // Check Siswa
          const sSnap = await getDocs(
            query(collection(db, 'siswa'), where('username', 'in', usernamesToTry), limit(5))
          );
          if (!sSnap.empty) {
            const matchedSiswa = sSnap.docs.find((d) => String(d.data().password || '').trim() === passwordStr);
            if (matchedSiswa) {
              const s = { ...matchedSiswa.data(), id: matchedSiswa.id } as any;
              const studentUser = {
                id: matchedSiswa.id,
                username: s.username,
                role: 'Siswa',
                nama: s.nama,
                id_siswa: matchedSiswa.id,
                id_kelas: normalizeId(s.id_kelas),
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
            now: Date.now(),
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
          let currExpiry = Date.now() + 10 * 60000;
          if (atSet.exists()) {
            const data = atSet.data();
            if (data.token_expiry && Date.now() >= data.token_expiry) {
              currToken = Math.random().toString(36).substring(2, 8).toUpperCase();
              currExpiry = Date.now() + 10 * 60000;
              await updateDoc(atSetRef, { current_token: currToken, token_expiry: currExpiry });
              this.settingsCache = null;
            } else {
              currToken = data.current_token || currToken;
              currExpiry = data.token_expiry || currExpiry;
            }
          }
          return { success: true, data: { token: currToken, expiry: currExpiry } };
        }

        case 'get_dashboard_stats': {
          const [guru, siswa, mapel, kelas, ujian, nilai, progres, logs] = await Promise.all([
            this.getCol('guru'),
            this.getCol('siswa'),
            this.getCol('mapel'),
            this.getCol('kelas'),
            this.getCol('ujian'),
            this.getCol('nilai'),
            this.getCol('progres'),
            this.getCol('log_aktivitas'),
          ]);

          return {
            success: true,
            data: computeDashboardStats({ guru, siswa, mapel, kelas, ujian, nilai, progres, logs }),
          };
        }

        case 'get_ujian_siswa': {
          const studentId = normalizeId(payload.id_siswa);
          const studentKelasId = normalizeId(payload.id_kelas);

          // Scoped queries only: never read other students' nilai or progres
          const [activeUjianSnap, stMapel, nilaiSnap, progSnap] = await Promise.all([
            getDocs(query(collection(db, 'ujian'), where('status', '==', 'Aktif'), limit(200))),
            this.getCol('mapel'),
            studentId
              ? getDocs(query(collection(db, 'nilai'), where('id_siswa', '==', studentId), limit(100)))
              : Promise.resolve(null),
            studentId
              ? getDocs(query(collection(db, 'progres'), where('id_siswa', '==', studentId), limit(100)))
              : Promise.resolve(null),
          ]);

          const stUj = activeUjianSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
          const stNilai = nilaiSnap ? nilaiSnap.docs.map((d) => ({ ...d.data(), id: d.id })) : [];
          const stProg = progSnap ? progSnap.docs.map((d) => ({ ...d.data(), id: d.id })) : [];

          const exams = stUj
            .filter((u: any) => examMatchesClass(u.id_kelas, studentKelasId))
            .map((u: any) => {
              const examId = normalizeId(u.id);
              const matchedNilai = stNilai.find((n: any) => normalizeId(n.id_ujian) === examId);
              const matchedProg = stProg.find((pr: any) => normalizeId(pr.id_ujian) === examId);
              let statusPengerjaan: 'Selesai' | 'Mengerjakan' | 'Belum Mulai' | 'Terindikasi Curang' | 'Dipaksa Selesai' =
                'Belum Mulai';
              if (matchedNilai) {
                statusPengerjaan =
                  matchedNilai.terindikasi_curang ||
                  String(matchedNilai.status || '')
                    .toLowerCase()
                    .includes('curang')
                    ? 'Terindikasi Curang'
                    : isForceFinishedStatus(matchedNilai)
                      ? STATUS_DIPAKSA_SELESAI
                      : 'Selesai';
              } else if (matchedProg) {
                if (
                  matchedProg.terindikasi_curang ||
                  String(matchedProg.status || '')
                    .toLowerCase()
                    .includes('curang')
                ) {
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
                nama_mapel: stMapel.find((m: any) => normalizeId(m.id) === normalizeId(u.id_mapel))?.nama || '-',
                status_pengerjaan: statusPengerjaan,
                pelanggaran: Number(matchedProg?.pelanggaran ?? matchedNilai?.pelanggaran) || 0,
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
          const [chkNilai, targetU2, existingProgs] = await Promise.all([
            getDocs(
              query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
            ),
            getDoc(doc(db, 'ujian', uId)),
            this.findProgresDocs(uId, sId),
          ]);

          if (!chkNilai.empty) return { success: false, message: 'Ujian sudah diselesaikan!' };

          const dtUjian = targetU2.data() || {};
          const mappedUjian = {
            ...dtUjian,
            durasi: Number(dtUjian.durasi_menit) || Number(dtUjian.durasi) || 0,
            min_kumpul: Number(dtUjian.min_kumpul) || 0,
            jml_soal: Number(dtUjian.jml_soal) || 0,
            jml_essay: Number(dtUjian.jml_essay) || 0,
            jml_opsi: Number(dtUjian.jml_opsi) || 4,
          };

          // Note: ExamRoom renders PDF questions + LJK grid directly; only read `soal` if needed
          const qSoals = await getDocs(query(collection(db, 'soal'), where('id_ujian', '==', uId), limit(250)));
          const qData = qSoals.docs.map((d) => {
            const dt = { ...d.data() };
            delete dt.jawaban;
            delete dt.jawaban_benar;
            return { id_soal: d.id, ...dt };
          });

          const canonicalId = makeProgresDocId(uId, sId);
          let existingJawaban: Record<string, string> = {};
          let existingPelanggaran = 0;
          let startedAt = Date.now();

          if (existingProgs.length === 0) {
            const total_soal = mappedUjian.jml_soal + mappedUjian.jml_essay;
            await setDoc(
              doc(db, 'progres', canonicalId),
              {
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
                updatedAt: startedAt,
              },
              { merge: true }
            );
            this.knownProgresDocs.add(canonicalId);
          } else {
            const progDoc = existingProgs[0];
            const progData = progDoc.data;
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
              started_at: startedAt,
            },
          };
        }

        case 'update_terjawab': {
          const uId = normalizeId(payload.id_ujian);
          const sId = normalizeId(payload.id_siswa);
          if (!uId || !sId) return { success: false, message: 'ID ujian/siswa tidak valid' };
          const terjawabNum = Math.max(0, Number(payload.terjawab) || 0);
          const canonicalId = makeProgresDocId(uId, sId);
          if (this.knownProgresDocs.has(canonicalId)) {
            await updateDoc(doc(db, 'progres', canonicalId), {
              terjawab: terjawabNum,
              updatedAt: Date.now(),
            });
            return { success: true };
          }
          const progs = await this.findProgresDocs(uId, sId);
          if (progs.length > 0) {
            await updateDoc(doc(db, 'progres', progs[0].id), {
              terjawab: terjawabNum,
              updatedAt: Date.now(),
            });
          }
          return { success: true };
        }

        case 'record_violation': {
          const uId = normalizeId(payload.id_ujian);
          const sId = normalizeId(payload.id_siswa);
          if (!uId || !sId) return { success: false, message: 'ID ujian/siswa tidak valid' };
          const progs = await this.findProgresDocs(uId, sId);
          const violationUpdates: Record<string, any> = {
            pelanggaran: Number(payload.pelanggaran) || 0,
            alasan_pelanggaran: String(payload.alasan_pelanggaran || ''),
            last_violation_at: Date.now(),
            updatedAt: Date.now(),
          };
          if (payload.terindikasi_curang) {
            violationUpdates.status = 'Terindikasi Curang';
            violationUpdates.terindikasi_curang = true;
          }
          if (progs.length > 0) {
            await updateDoc(doc(db, 'progres', progs[0].id), violationUpdates);
          } else {
            const canonicalId = makeProgresDocId(uId, sId);
            const total_soal = await this.resolveExamTotalSoal(uId, payload.total_soal);
            await setDoc(
              doc(db, 'progres', canonicalId),
              {
                id_ujian: uId,
                id_siswa: sId,
                status: payload.terindikasi_curang ? 'Terindikasi Curang' : 'Sedang Mengerjakan',
                terjawab: Number(payload.terjawab) || 0,
                total_soal,
                jawaban_sementara: payload.jawaban || {},
                terindikasi_curang: Boolean(payload.terindikasi_curang),
                started_at: Number(payload.started_at) || Date.now(),
                ...violationUpdates,
              },
              { merge: true }
            );
            this.knownProgresDocs.add(canonicalId);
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
            getDocs(
              query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
            ),
            getDocs(
              query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
            ),
            getDoc(doc(db, 'ujian', uId)),
          ]);

          let kelasId = normalizeId(payload.id_kelas);
          if (!kelasId) {
            const sDoc = await getDoc(doc(db, 'siswa', sId));
            if (sDoc.exists()) {
              kelasId = normalizeId(sDoc.data()?.id_kelas);
            } else {
              // Targeted lookup instead of scanning entire `siswa` collection
              const byUser = await getDocs(query(collection(db, 'siswa'), where('username', '==', sId), limit(1)));
              if (!byUser.empty) {
                kelasId = normalizeId(byUser.docs[0].data()?.id_kelas);
              } else {
                const byNis = await getDocs(query(collection(db, 'siswa'), where('nis', '==', sId), limit(1)));
                if (!byNis.empty) {
                  kelasId = normalizeId(byNis.docs[0].data()?.id_kelas);
                }
              }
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
            now: Date.now(),
          });

          if (existingNilaiDoc) {
            await updateDoc(doc(db, 'nilai', existingNilaiDoc.id), forceResult.nilaiDocPayload);
          } else {
            await setDoc(doc(collection(db, 'nilai')), forceResult.nilaiDocPayload);
          }

          if (!fsQ.empty) {
            await Promise.all(
              fsQ.docs.map((d) => updateDoc(doc(db, 'progres', d.id), forceResult.progresUpdatePayload))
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
              nilai_asli: forceResult.nilaiAsli,
            },
          };
        }

        case 'buka_akses_ujian': {
          const uId = normalizeId(payload.id_ujian);
          const sId = normalizeId(payload.id_siswa);
          if (!uId || !sId) {
            return { success: false, message: 'ID ujian atau siswa tidak valid.' };
          }

          const [progQ, nilaiQ, ujianDoc] = await Promise.all([
            getDocs(
              query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
            ),
            getDocs(
              query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
            ),
            getDoc(doc(db, 'ujian', uId)),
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
            now: Date.now(),
          });

          if (!progQ.empty) {
            await Promise.all(
              progQ.docs.map((d) => updateDoc(doc(db, 'progres', d.id), reopenResult.progresRestorePayload))
            );
          } else {
            await setDoc(
              doc(db, 'progres', makeProgresDocId(uId, sId)),
              reopenResult.progresRestorePayload,
              { merge: true }
            );
          }

          if (!nilaiQ.empty) {
            await Promise.all(nilaiQ.docs.map((d) => deleteDoc(doc(db, 'nilai', d.id))));
          }

          return {
            success: true,
            data: {
              status: 'Sedang Mengerjakan',
              terjawab: reopenResult.terjawab,
              total_soal: reopenResult.totalSoal,
            },
          };
        }

        case 'check_progres_status': {
          const uId = normalizeId(payload.id_ujian);
          const sId = normalizeId(payload.id_siswa);
          if (!uId || !sId) return { success: true, force_submit: false };

          const progs = await this.findProgresDocs(uId, sId);
          if (progs.length > 0) {
            const isForced = progs.some((p) => Boolean(p.data.force_submit || isForceFinishedStatus(p.data)));
            return { success: true, force_submit: isForced };
          }

          if (payload.total_soal !== undefined) {
            const doneCheck = await getDocs(
              query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
            );
            if (doneCheck.empty) {
              const total_soal = await this.resolveExamTotalSoal(uId, Number(payload.total_soal));
              const canonicalId = makeProgresDocId(uId, sId);
              await setDoc(
                doc(db, 'progres', canonicalId),
                {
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
                  updatedAt: Date.now(),
                },
                { merge: true }
              );
              this.knownProgresDocs.add(canonicalId);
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

          const canonicalId = makeProgresDocId(uId, sId);
          const sig = `${Number(payload.terjawab) || 0}::${JSON.stringify(payload.jawaban || {})}`;
          if (this.lastSyncSignatures.get(canonicalId) === sig) {
            return { success: true, force_submit: false };
          }

          // Fast path: 0-read direct update when canonical progress doc is already confirmed
          if (this.knownProgresDocs.has(canonicalId)) {
            const updates: Record<string, any> = { updatedAt: Date.now() };
            if (payload.terjawab !== undefined) {
              const t = Number(payload.terjawab);
              updates.terjawab = Number.isFinite(t) && t >= 0 ? t : 0;
            }
            if (payload.jawaban !== undefined && payload.jawaban !== null && typeof payload.jawaban === 'object') {
              updates.jawaban_sementara = payload.jawaban;
            }
            try {
              await updateDoc(doc(db, 'progres', canonicalId), updates);
              this.lastSyncSignatures.set(canonicalId, sig);
              return { success: true, force_submit: false };
            } catch (fastErr: any) {
              if (fastErr?.code !== 'not-found') throw fastErr;
              this.knownProgresDocs.delete(canonicalId);
            }
          }

          const progs = await this.findProgresDocs(uId, sId);
          if (progs.length > 0) {
            const isForced = progs.some((p) => Boolean(p.data.force_submit || isForceFinishedStatus(p.data)));
            if (isForced) {
              return { success: true, force_submit: true };
            }
            const progDoc = progs[0];
            const updates: any = { updatedAt: Date.now() };
            if (payload.terjawab !== undefined) {
              const t = Number(payload.terjawab);
              updates.terjawab = Number.isFinite(t) && t >= 0 ? t : 0;
            }
            if (payload.jawaban !== undefined && payload.jawaban !== null && typeof payload.jawaban === 'object') {
              updates.jawaban_sementara = payload.jawaban;
            }
            const parsedTotal = Number(payload.total_soal);
            if (!progDoc.data.total_soal && Number.isFinite(parsedTotal) && parsedTotal > 0) {
              updates.total_soal = parsedTotal;
            }
            const parsedStarted = Number(payload.started_at);
            if (!progDoc.data.started_at && Number.isFinite(parsedStarted) && parsedStarted > 0) {
              updates.started_at = parsedStarted;
            }
            await updateDoc(doc(db, 'progres', progDoc.id), updates);
            this.lastSyncSignatures.set(canonicalId, sig);
          } else {
            const doneCheck = await getDocs(
              query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
            );
            if (doneCheck.empty) {
              const total_soal = await this.resolveExamTotalSoal(uId, Number(payload.total_soal));
              await setDoc(
                doc(db, 'progres', canonicalId),
                {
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
                  updatedAt: Date.now(),
                },
                { merge: true }
              );
              this.knownProgresDocs.add(canonicalId);
              this.lastSyncSignatures.set(canonicalId, sig);
            } else if (doneCheck.docs.some((d) => isForceFinishedStatus(d.data()))) {
              return { success: true, force_submit: true };
            }
          }
          return { success: true, force_submit: false };
        }

        case 'submit_ujian': {
          const uId = normalizeId(payload.id_ujian);
          const sId = normalizeId(payload.id_siswa);
          const canonicalId = makeProgresDocId(uId, sId);
          this.lastSyncSignatures.delete(canonicalId);
          this.knownProgresDocs.delete(canonicalId);

          const [existingNilaiQ, existingProgQ, ujianDoc] = await Promise.all([
            getDocs(
              query(collection(db, 'nilai'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
            ),
            getDocs(
              query(collection(db, 'progres'), where('id_ujian', '==', uId), where('id_siswa', '==', sId), limit(5))
            ),
            getDoc(doc(db, 'ujian', uId)),
          ]);
          const isCheating = Boolean(payload.terindikasi_curang);
          const isForceSubmitted =
            Boolean(payload.dipaksa_selesai) ||
            existingNilaiQ.docs.some((d) => isForceFinishedStatus(d.data())) ||
            existingProgQ.docs.some((d) => Boolean(d.data().force_submit || isForceFinishedStatus(d.data())));
          const pelanggaranCount = Number(payload.pelanggaran) || 0;
          const alasanPelanggaran = String(payload.alasan_pelanggaran || '');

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
              now: Date.now(),
            });

            if (existingNilaiDoc) {
              await updateDoc(doc(db, 'nilai', existingNilaiDoc.id), forceResult.nilaiDocPayload);
            } else {
              await setDoc(doc(collection(db, 'nilai')), forceResult.nilaiDocPayload);
            }

            if (!existingProgQ.empty) {
              await Promise.all(
                existingProgQ.docs.map((d) => updateDoc(doc(db, 'progres', d.id), forceResult.progresUpdatePayload))
              );
            } else {
              await setDoc(doc(db, 'progres', canonicalId), forceResult.progresUpdatePayload, { merge: true });
            }

            return {
              success: true,
              message: 'Ujian diselesaikan paksa oleh Pengawas. Seluruh jawaban tersimpan telah dikirim!',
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
                    updatedAt: Date.now(),
                  })
                )
              );
            } else {
              const total_soal = await this.resolveExamTotalSoal(uId, totalSoalHint);
              await setDoc(
                doc(db, 'progres', canonicalId),
                {
                  id_ujian: uId,
                  id_siswa: sId,
                  status: finalStatus,
                  terjawab: answeredCountOnSubmit,
                  total_soal,
                  jawaban_sementara: payload.jawaban || {},
                  terindikasi_curang: isCheating,
                  pelanggaran: pelanggaranCount,
                  alasan_pelanggaran: alasanPelanggaran,
                  updatedAt: Date.now(),
                },
                { merge: true }
              );
            }
          };

          if (!existingNilaiQ.empty) {
            if (isCheating) {
              await updateDoc(doc(db, 'nilai', existingNilaiQ.docs[0].id), {
                status: 'Terindikasi Curang',
                terindikasi_curang: true,
                pelanggaran: pelanggaranCount,
                alasan_pelanggaran: alasanPelanggaran,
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
            jmlSoal: jml_soal_pg,
          });

          const essayCount = Number(payload.jml_essay ?? (ujianDoc.exists() ? ujianDoc.data()?.jml_essay : 0)) || 0;
          await setDoc(doc(collection(db, 'nilai')), {
            id_ujian: uId,
            id_siswa: sId,
            nilai_pg: Number.isFinite(score) ? score : 0,
            nilai_asli: Number.isFinite(score) ? score : 0,
            benar_pg: Number.isFinite(bn) ? bn : 0,
            nilai_katrol: 0,
            status: finalStatus,
            terindikasi_curang: isCheating,
            pelanggaran: pelanggaranCount,
            alasan_pelanggaran: alasanPelanggaran,
            jawaban_essay: JSON.stringify(payload.jawaban || {}),
            status_koreksi: essayCount > 0 ? 'Belum Dikoreksi' : 'Tidak Ada Essay',
            createdAt: Date.now(),
          });

          await upsertFinalProgres(total_soal_ujian);
          return {
            success: true,
            message: isCheating
              ? 'Ujian dihentikan otomatis: Terindikasi Curang!'
              : 'Lembar Jawaban Berhasil Terkirim!',
          };
        }

        case 'get_kelas':
          return { success: true, data: await this.getCol('kelas') };
        case 'get_mapel':
          return { success: true, data: await this.getCol('mapel') };
        case 'get_guru':
          return { success: true, data: await this.getCol('guru') };
        case 'get_siswa':
          return { success: true, data: await this.getCol('siswa') };
        case 'get_ujian':
          return { success: true, data: await this.getCol('ujian') };
        case 'get_all_cp':
          return { success: true, data: await this.getCol('capaian_pembelajaran') };
        case 'get_rekap':
          return { success: true, data: await this.getCol('nilai') };
        case 'get_progres':
          return { success: true, data: await this.getCol('progres') };
        case 'get_log_aktivitas':
          return { success: true, data: await this.getCol('log_aktivitas') };
        case 'get_koreksi_list': {
          const kl = await getDocs(
            query(collection(db, 'nilai'), where('status_koreksi', '==', 'Belum Dikoreksi'), limit(1000))
          );
          return { success: true, data: kl.docs.map((d) => ({ id: d.id, ...d.data() })) };
        }
        case 'get_bank_soal':
          return { success: true, data: await this.getCol('soal') };

        default:
          return { success: false, message: `Action ${action} not implemented in Firestore.` };
      }
    } catch (error: any) {
      if (isPermissionDeniedError(error)) {
        handleFirestoreError(error, OperationType.WRITE, action);
      }
      console.error('Firestore call failed:', error);
      let msg = error.message || 'Database error occurred';
      if (error.code === 'resource-exhausted' || msg.includes('Quota limit exceeded')) {
        msg = 'Error: Quota server harian telah habis. Silakan coba kembali besok atau hubungi administrator.';
      }
      return { success: false, message: msg };
    }
  }
}

export const api = new FirestoreAPI();
