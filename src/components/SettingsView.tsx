import { useState, useEffect } from 'react';
import { useApp } from '../lib/context';
import { api } from '../lib/api';
import { isTokenFeatureEnabled, isKatrolFeatureEnabled } from '../lib/tokenSettings';
import { toast } from './ui/Toast';
import { Settings, Save, DatabaseBackup } from 'lucide-react';
import { BackupRestorePanel } from './BackupRestorePanel';

export function SettingsView({ defaultTab = 'umum' }: { defaultTab?: 'umum' | 'backup' }) {
  const { user, settings, refreshSettings } = useApp();
  const [activeTab, setActiveTab] = useState<'umum' | 'backup'>(defaultTab);
  const [savingToken, setSavingToken] = useState(false);
  const [savingKatrol, setSavingKatrol] = useState(false);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);
  const [formData, setFormData] = useState({ 
    appName: '', 
    adminName: '', 
    namaSekolah: '',
    logo_instansi: '',
    fitur_katrol: true,
    tampilkan_jawaban_benar: false,
    fitur_token: true
  });

  useEffect(() => {
    if (settings) {
      setFormData({ 
        appName: settings.appName || '', 
        adminName: settings.adminName || '', 
        namaSekolah: settings.namaSekolah || '',
        logo_instansi: settings.logo_instansi || '',
        fitur_katrol: isKatrolFeatureEnabled(settings),
        tampilkan_jawaban_benar: settings.tampilkan_jawaban_benar === true,
        fitur_token: isTokenFeatureEnabled(settings)
      });
    }
  }, [settings]);

  const handleToggleKatrol = async () => {
    if (savingKatrol) return;
    const nextValue = !formData.fitur_katrol;
    setFormData(prev => ({ ...prev, fitur_katrol: nextValue }));
    setSavingKatrol(true);
    try {
      const res = await api.call('set_fitur_katrol', { fitur_katrol: nextValue });
      if (res.success) {
        await refreshSettings();
        toast(
          nextValue
            ? 'Fitur Katrol Nilai DIAKTIFKAN. Fitur katrol nilai kini tampil di menu Proses Nilai.'
            : 'Fitur Katrol Nilai DINONAKTIFKAN. Fitur katrol nilai disembunyikan dari menu Proses Nilai.',
          'success'
        );
      } else {
        setFormData(prev => ({ ...prev, fitur_katrol: !nextValue }));
        toast('Gagal mengubah pengaturan katrol nilai: ' + res.message, 'error');
      }
    } catch (e: any) {
      setFormData(prev => ({ ...prev, fitur_katrol: !nextValue }));
      toast('Error: ' + e.message, 'error');
    } finally {
      setSavingKatrol(false);
    }
  };

  const handleToggleToken = async () => {
    if (savingToken) return;
    const nextValue = !formData.fitur_token;
    setFormData(prev => ({ ...prev, fitur_token: nextValue }));
    setSavingToken(true);
    try {
      const res = await api.call('set_fitur_token', { fitur_token: nextValue });
      if (res.success) {
        await refreshSettings();
        toast(
          nextValue
            ? 'Fungsi Token Siswa DIAKTIFKAN. Siswa wajib memasukkan token saat login.'
            : 'Fungsi Token Siswa DINONAKTIFKAN. Seluruh siswa dapat login langsung tanpa token.',
          'success'
        );
      } else {
        setFormData(prev => ({ ...prev, fitur_token: !nextValue }));
        toast('Gagal mengubah pengaturan token: ' + res.message, 'error');
      }
    } catch (e: any) {
      setFormData(prev => ({ ...prev, fitur_token: !nextValue }));
      toast('Error: ' + e.message, 'error');
    } finally {
      setSavingToken(false);
    }
  };

  const handleSubmit = async (e: any) => {
    e.preventDefault();
    try {
      const res = await api.call('save_settings', formData);
      if (res.success) {
        toast("Pengaturan berhasil disimpan.", "success");
        await refreshSettings();
      } else {
        toast("Gagal: " + res.message, "error");
      }
    } catch (e: any) {
      toast("Error: " + e.message, "error");
    }
  };

  const isAdmin = user?.role === 'Admin';

  return (
    <div className={`w-full ${activeTab === 'backup' ? 'max-w-4xl' : 'max-w-2xl'} space-y-4 sm:space-y-5`}>
      {/* Submenu Tabs (Admin) */}
      {isAdmin && (
        <div
          className="bg-white border border-slate-200 rounded-2xl p-1.5 flex flex-wrap gap-1.5"
          role="tablist"
          aria-label="Menu Pengaturan Admin"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'umum'}
            data-testid="tab-settings-general"
            onClick={() => setActiveTab('umum')}
            className={`flex-1 min-w-[140px] min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === 'umum'
                ? 'bg-violet-600 text-white shadow-[0_4px_12px_rgba(139,92,246,0.28)]'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Pengaturan Umum</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'backup'}
            data-testid="tab-settings-backup"
            onClick={() => setActiveTab('backup')}
            className={`flex-1 min-w-[140px] min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === 'backup'
                ? 'bg-violet-600 text-white shadow-[0_4px_12px_rgba(139,92,246,0.28)]'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <DatabaseBackup className="w-4 h-4 shrink-0" />
            <span>Backup &amp; Restore Data</span>
          </button>
        </div>
      )}

      {activeTab === 'backup' && isAdmin ? (
        <BackupRestorePanel />
      ) : (
        <div className="w-full bg-white border border-slate-200 rounded-3xl sm:rounded-[2rem] p-5 sm:p-8 shadow-none relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-violet-600/10 blur-[80px] pointer-events-none"></div>
          
          <div className="flex items-center gap-3.5 sm:gap-4 mb-6 sm:mb-8">
            <div className="w-11 h-11 sm:w-12 sm:h-12 bg-violet-500/10 text-violet-500 border border-violet-500/20 rounded-xl flex items-center justify-center shrink-0">
              <Settings className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">Pengaturan Sistem</h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">Konfigurasi preferensi aplikasi</p>
            </div>
          </div>

      <form onSubmit={handleSubmit} className="space-y-5 sm:space-y-6 relative z-10">
        <div>
          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Nama Aplikasi</label>
          <input 
            type="text" 
            value={formData.appName} 
            onChange={e => setFormData({...formData, appName: e.target.value})} 
            className="w-full bg-slate-50 border border-slate-200 p-3.5 sm:p-4 rounded-xl text-sm sm:text-base text-slate-900 outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10 smooth-transition" 
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Nama Administrator</label>
          <input 
            type="text" 
            value={formData.adminName} 
            onChange={e => setFormData({...formData, adminName: e.target.value})} 
            className="w-full bg-slate-50 border border-slate-200 p-3.5 sm:p-4 rounded-xl text-sm sm:text-base text-slate-900 outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10 smooth-transition" 
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Nama Instansi / Sekolah</label>
          <input 
            type="text" 
            value={formData.namaSekolah} 
            onChange={e => setFormData({...formData, namaSekolah: e.target.value})} 
            className="w-full bg-slate-50 border border-slate-200 p-3.5 sm:p-4 rounded-xl text-sm sm:text-base text-slate-900 outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10 smooth-transition" 
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">URL Logo Instansi</label>
          <input 
            type="text" 
            value={formData.logo_instansi} 
            onChange={e => setFormData({...formData, logo_instansi: e.target.value})} 
            placeholder="https://example.com/logo.png"
            className="w-full bg-slate-50 border border-slate-200 p-3.5 sm:p-4 rounded-xl text-sm sm:text-base text-slate-900 outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10 smooth-transition" 
          />
        </div>
        <div className="flex items-start sm:items-center justify-between bg-slate-50 p-4 rounded-2xl border border-slate-100 gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-slate-800">Fitur Katrol Nilai</p>
              <span
                data-testid="katrol-status-badge"
                className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                  formData.fitur_katrol
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-200/80 text-slate-600 border-slate-300'
                }`}
              >
                {formData.fitur_katrol ? 'AKTIF (ON)' : 'NONAKTIF (OFF)'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Perubahan langsung tersimpan otomatis. Jika NONAKTIF (OFF), fitur katrol nilai disembunyikan dari menu Proses Nilai.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={formData.fitur_katrol}
            aria-label="Toggle Fitur Katrol Nilai"
            data-testid="toggle-fitur-katrol"
            disabled={savingKatrol}
            onClick={handleToggleKatrol}
            className={`w-12 h-6 flex items-center rounded-full p-1 shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${formData.fitur_katrol ? 'bg-emerald-500' : 'bg-slate-300'}`}
          >
            <div className={`w-4 h-4 bg-white rounded-full shadow-xs transition-transform ${formData.fitur_katrol ? 'transform translate-x-6' : ''}`} />
          </button>
        </div>

        <div className="flex flex-col gap-3.5 sm:gap-4 border-t border-slate-100 pt-4">
          <div className="flex items-start sm:items-center justify-between bg-slate-50 p-4 rounded-2xl border border-slate-100 gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800">Tampilkan Jawaban Benar</p>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">Jika aktif, menu Proses Nilai dan Nilai Akhir di Pengawas menampilkan jumlah jawaban benar, dan input nilai ujian manual tersedia di menu Proses Nilai.</p>
            </div>
            <button
              type="button"
              onClick={() => setFormData({...formData, tampilkan_jawaban_benar: !formData.tampilkan_jawaban_benar})}
              className={`w-12 h-6 flex items-center rounded-full p-1 shrink-0 transition-colors ${formData.tampilkan_jawaban_benar ? 'bg-emerald-500' : 'bg-slate-300'}`}
            >
              <div className={`w-4 h-4 bg-white rounded-full transition-transform ${formData.tampilkan_jawaban_benar ? 'transform translate-x-6' : ''}`} />
            </button>
          </div>

          <div className="flex items-start sm:items-center justify-between bg-slate-50 p-4 rounded-2xl border border-slate-100 gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-slate-800">Fungsi Token Siswa</p>
                <span
                  data-testid="token-status-badge"
                  className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                    formData.fitur_token
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-200/80 text-slate-600 border-slate-300'
                  }`}
                >
                  {formData.fitur_token ? 'AKTIF (ON)' : 'NONAKTIF (OFF)'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Perubahan langsung tersimpan otomatis. Jika NONAKTIF (OFF), seluruh siswa dapat langsung login tanpa memasukkan token.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={formData.fitur_token}
              aria-label="Toggle Fungsi Token Siswa"
              data-testid="toggle-fitur-token"
              disabled={savingToken}
              onClick={handleToggleToken}
              className={`w-12 h-6 flex items-center rounded-full p-1 shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${formData.fitur_token ? 'bg-emerald-500' : 'bg-slate-300'}`}
            >
              <div className={`w-4 h-4 bg-white rounded-full shadow-xs transition-transform ${formData.fitur_token ? 'transform translate-x-6' : ''}`} />
            </button>
          </div>
        </div>
        <div className="pt-2">
          <button type="submit" className="w-full sm:w-auto min-h-[46px] bg-violet-600 hover:bg-violet-700 text-white font-semibold py-3 px-8 rounded-full flex items-center justify-center gap-2 btn-touch shadow-[0_4px_15px_rgba(139,92,246,0.3)]">
            <Save className="w-5 h-5" /> Simpan Pengaturan
          </button>
        </div>
      </form>
        </div>
      )}
    </div>
  );
}
