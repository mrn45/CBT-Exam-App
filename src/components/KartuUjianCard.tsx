import { KartuStudentRecord, KartuUjianSettings, PaperSize } from '../lib/kartuUjian';

interface KartuUjianCardProps {
  student: KartuStudentRecord;
  kelasName: string;
  settings: KartuUjianSettings;
  paperSize?: PaperSize;
  isPreview?: boolean;
}

export function KartuUjianCard({
  student,
  kelasName,
  settings,
  paperSize = settings.ukuran_kertas,
  isPreview = false
}: KartuUjianCardProps) {
  const isF4 = paperSize === 'F4';

  return (
    <div
      className={`kartu-ujian-card bg-white border border-slate-800 rounded-md flex flex-col justify-between overflow-hidden box-border text-slate-900 select-none ${
        isPreview
          ? 'w-full max-w-[420px] min-h-[235px] p-3.5 shadow-md'
          : isF4
            ? 'w-full h-full p-[3mm]'
            : 'w-full h-full p-[2.4mm]'
      }`}
    >
      {/* Header / Kop Kartu */}
      <div
        className={`flex items-center gap-2 border-b-[1.5px] border-slate-900 ${
          isPreview ? 'pb-2 mb-2.5' : isF4 ? 'pb-[1.6mm] mb-[1.6mm]' : 'pb-[1.2mm] mb-[1.2mm]'
        }`}
      >
        {settings.logo_kop ? (
          <img
            src={settings.logo_kop}
            alt="Logo Sekolah"
            className={`${
              isPreview ? 'w-11 h-11' : isF4 ? 'w-[10.5mm] h-[10.5mm]' : 'w-[9mm] h-[9mm]'
            } object-contain shrink-0`}
          />
        ) : null}

        <div className="flex-1 text-center min-w-0 leading-tight">
          {settings.kop_kartu?.trim() && (
            <p
              className={`${
                isPreview ? 'text-[10px]' : 'text-[6.8pt]'
              } font-bold uppercase tracking-wide text-slate-600 truncate`}
            >
              {settings.kop_kartu}
            </p>
          )}
          <p
            className={`${
              isPreview ? 'text-[13px]' : isF4 ? 'text-[9pt]' : 'text-[8.5pt]'
            } font-extrabold uppercase tracking-tight text-slate-900 truncate`}
          >
            {settings.nama_sekolah || 'NAMA SEKOLAH'}
          </p>
          <p
            className={`${
              isPreview ? 'text-[11px]' : 'text-[7.5pt]'
            } font-bold uppercase text-violet-900 truncate`}
          >
            {settings.header_kartu || 'KARTU PESERTA UJIAN'}
          </p>
          <p
            className={`${
              isPreview ? 'text-[10px]' : 'text-[6.8pt]'
            } font-semibold text-slate-700 truncate`}
          >
            {[settings.nama_ujian, settings.jenis_ujian, settings.tahun_pelajaran ? `TA ${settings.tahun_pelajaran}` : '']
              .filter(Boolean)
              .join(' • ')}
          </p>
        </div>
      </div>

      {/* Body: Data Siswa + TTD Kepala Sekolah */}
      <div className="flex-1 flex items-stretch justify-between gap-2 min-h-0">
        {/* Student Info */}
        <div className="flex-1 min-w-0 flex flex-col justify-center">
          <table
            className={`w-full border-collapse ${
              isPreview ? 'text-[12px]' : isF4 ? 'text-[7.8pt]' : 'text-[7.2pt]'
            }`}
          >
            <tbody>
              <tr>
                <td className="font-semibold text-slate-600 align-top pr-1 whitespace-nowrap w-[52px]">
                  Nama
                </td>
                <td className="font-semibold text-slate-600 align-top pr-1 w-2">:</td>
                <td className="font-bold text-slate-900 align-top leading-tight break-words">
                  {student.nama || '-'}
                </td>
              </tr>
              <tr>
                <td className="font-semibold text-slate-600 align-top pr-1 whitespace-nowrap pt-[1.5px]">
                  Kelas
                </td>
                <td className="font-semibold text-slate-600 align-top pr-1 pt-[1.5px]">:</td>
                <td className="font-semibold text-slate-800 align-top pt-[1.5px] truncate">
                  {kelasName || '-'}
                  {student.nis ? ` (NIS: ${student.nis})` : ''}
                </td>
              </tr>
              <tr>
                <td className="font-semibold text-slate-600 align-middle pr-1 whitespace-nowrap pt-[2.5px]">
                  Username
                </td>
                <td className="font-semibold text-slate-600 align-middle pr-1 pt-[2.5px]">:</td>
                <td className="align-middle pt-[2.5px]">
                  <span
                    className={`inline-block font-mono font-bold bg-slate-100 border border-slate-300 rounded px-1.5 py-[0.5px] text-slate-900 ${
                      isPreview ? 'text-[11px]' : 'text-[7.2pt]'
                    }`}
                  >
                    {student.username || '-'}
                  </span>
                </td>
              </tr>
              <tr>
                <td className="font-semibold text-slate-600 align-middle pr-1 whitespace-nowrap pt-[2px]">
                  Password
                </td>
                <td className="font-semibold text-slate-600 align-middle pr-1 pt-[2px]">:</td>
                <td className="align-middle pt-[2px]">
                  <span
                    className={`inline-block font-mono font-bold bg-slate-100 border border-slate-300 rounded px-1.5 py-[0.5px] text-slate-900 ${
                      isPreview ? 'text-[11px]' : 'text-[7.2pt]'
                    }`}
                  >
                    {student.password || '-'}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Principal Signature Block */}
        <div
          className={`${
            isPreview ? 'w-[140px]' : 'w-[31mm]'
          } shrink-0 flex flex-col justify-end items-center text-center leading-tight pl-1 border-l border-dashed border-slate-200`}
        >
          {settings.kota_tanggal?.trim() && (
            <p className={`${isPreview ? 'text-[9.5px]' : 'text-[6.2pt]'} text-slate-600 truncate max-w-full`}>
              {settings.kota_tanggal}
            </p>
          )}
          <p className={`${isPreview ? 'text-[10px]' : 'text-[6.5pt]'} font-semibold text-slate-700`}>
            {settings.jabatan_ttd || 'Kepala Sekolah'}
          </p>

          <div
            className={`w-full flex items-center justify-center ${
              isPreview ? 'h-12 my-0.5' : isF4 ? 'h-[11mm] my-[0.5mm]' : 'h-[8.8mm] my-[0.4mm]'
            }`}
          >
            {settings.ttd_kepala_sekolah ? (
              <img
                src={settings.ttd_kepala_sekolah}
                alt="TTD Kepala Sekolah"
                className="max-h-full max-w-full object-contain mix-blend-multiply"
              />
            ) : (
              <div className="w-14 border-b border-dotted border-slate-300" />
            )}
          </div>

          <p
            className={`${
              isPreview ? 'text-[10.5px]' : 'text-[6.8pt]'
            } font-bold text-slate-900 underline decoration-slate-700 underline-offset-2 truncate max-w-full`}
          >
            {settings.nama_kepala_sekolah || '.........................'}
          </p>
          {settings.nip_kepala_sekolah?.trim() && (
            <p className={`${isPreview ? 'text-[9px]' : 'text-[5.8pt]'} text-slate-600 truncate max-w-full`}>
              NIP. {settings.nip_kepala_sekolah}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
