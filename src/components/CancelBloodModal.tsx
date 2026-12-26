import { useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type {
  BloodBag,
  BloodIssue,
  BloodRequest,
  CancellationSource,
  CancelReturnStatus,
  CrossmatchRecord,
} from '../types/bloodBank';
import { CANCEL_REASONS } from '../types/bloodBank';
import {
  componentLabel,
  extractFriendlyError,
  nowTimeHHMM,
  todayIsoDate,
} from '../lib/utils';
import { executeBloodCancellation } from '../lib/cancellations';
import { handleFirestoreError, OperationType } from '../lib/firebase';
import { DateInput } from './DateInput';

export interface CancelBloodTarget {
  sumberBatal: CancellationSource;
  request?: BloodRequest | null;
  crossmatch?: CrossmatchRecord | null;
  issue?: BloodIssue | null;
  bag?: BloodBag | null;
}

interface CancelBloodModalProps {
  target: CancelBloodTarget;
  allCrossmatches: CrossmatchRecord[];
  allBags: BloodBag[];
  allIssues: BloodIssue[];
  staffName: string;
  uid: string;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

export function CancelBloodModal({
  target,
  allCrossmatches,
  allBags,
  allIssues,
  staffName,
  uid,
  onClose,
  onSuccess,
}: CancelBloodModalProps) {
  const [tanggalBatal, setTanggalBatal] = useState(todayIsoDate());
  const [jamBatal, setJamBatal] = useState(nowTimeHHMM());
  const [tanggalLahirPasien, setTanggalLahirPasien] = useState(
    target.request?.tanggalLahirPasien ||
      target.crossmatch?.tanggalLahirPasien ||
      target.issue?.tanggalLahirPasien ||
      ''
  );
  const [nomorFormulir, setNomorFormulir] = useState(
    target.request?.nomorFormulir ||
      target.crossmatch?.nomorFormulir ||
      target.issue?.nomorFormulir ||
      ''
  );
  const [dibatalkanOleh, setDibatalkanOleh] = useState(staffName);
  const [alasanSelect, setAlasanSelect] = useState(CANCEL_REASONS[0]);
  const [alasanCustom, setAlasanCustom] = useState('');
  const [statusKembali, setStatusKembali] = useState<CancelReturnStatus>(
    target.bag ? 'tersedia' : 'tetap'
  );
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hasBag = Boolean(target.bag);
  const nomorKantong =
    target.bag?.nomorKantong || target.crossmatch?.nomorKantong || target.issue?.nomorKantong || '';
  const komponen =
    target.bag?.komponen || target.crossmatch?.komponen || target.issue?.komponen || target.request?.komponen || '';
  const golStr = target.bag
    ? `${target.bag.golonganDarah}${target.bag.rhesus}`
    : target.crossmatch
      ? `${target.crossmatch.golDonor}${target.crossmatch.rhDonor}`
      : target.issue
        ? `${target.issue.golonganDarah}${target.issue.rhesus}`
        : '-';
  const namaPasien =
    target.request?.namaPasien ||
    target.crossmatch?.namaPasien ||
    target.issue?.namaPasien ||
    target.bag?.reservedPasien ||
    '-';
  const noRm = target.request?.noRm || target.crossmatch?.noRm || target.issue?.noRm || '-';
  const nomorPermintaan =
    target.request?.nomorPermintaan ||
    target.crossmatch?.nomorPermintaan ||
    target.issue?.nomorPermintaan ||
    '-';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const finalReason =
      alasanSelect === 'Alasan lain'
        ? alasanCustom.trim() || 'Alasan lain'
        : [alasanSelect, alasanCustom.trim()].filter(Boolean).join(' — ');

    if (!dibatalkanOleh.trim()) {
      setErrorMsg('Nama yang membatalkan wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      await executeBloodCancellation({
        sumberBatal: target.sumberBatal,
        request: target.request,
        crossmatch: target.crossmatch,
        issue: target.issue,
        bag: target.bag,
        allCrossmatches,
        allBags,
        allIssues,
        tanggalBatal,
        jamBatal,
        tanggalLahirPasien,
        nomorFormulir,
        dibatalkanOleh: dibatalkanOleh.trim(),
        alasanBatal: finalReason,
        statusKembali: hasBag ? statusKembali : 'tetap',
        catatan,
        petugasInput: staffName,
        uid,
      });
      await onSuccess();
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'blood_cancellations');
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/50">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-red-700" />
            <h3 className="text-base font-semibold text-slate-900">
              {hasBag
                ? target.bag?.status === 'keluar'
                  ? 'Pembatalan Darah Belum Digunakan'
                  : 'Batalkan Crossmatch & Kembalikan Darah'
                : 'Batalkan Permintaan Darah'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {errorMsg}
            </div>
          )}

          {/* Target summary */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
            <div>
              Pasien: <strong className="text-slate-900">{namaPasien}</strong> (
              <span className="font-mono">{noRm}</span>)
            </div>
            {nomorKantong && (
              <div>
                Kantong:{' '}
                <strong className="font-mono text-slate-900">{nomorKantong}</strong> ·{' '}
                {componentLabel(komponen)} {golStr}{' '}
                {target.bag?.status === 'keluar' && (
                  <span className="text-amber-700 font-semibold">(Sudah Keluar / Belum Dipakai)</span>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                No. Permintaan
              </label>
              <input
                readOnly
                value={nomorPermintaan}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-slate-100 text-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                No. Formulir
              </label>
              <input
                type="text"
                maxLength={64}
                value={nomorFormulir}
                onChange={(e) => setNomorFormulir(e.target.value)}
                placeholder="Nomor formulir permintaan"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Lahir Pasien
              </label>
              <DateInput
                value={tanggalLahirPasien}
                onChange={setTanggalLahirPasien}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Pembatalan *
              </label>
              <DateInput
                required
                value={tanggalBatal}
                onChange={setTanggalBatal}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jam Pembatalan *
              </label>
              <input
                type="time"
                required
                value={jamBatal}
                onChange={(e) => setJamBatal(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Yang Membatalkan (Dokter / Perawat / Petugas) *
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={dibatalkanOleh}
              onChange={(e) => setDibatalkanOleh(e.target.value)}
              placeholder="Contoh: dr. Andi / Ns. Sinta / Petugas UTDRS"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Alasan Pembatalan *
            </label>
            <select
              value={alasanSelect}
              onChange={(e) => setAlasanSelect(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {CANCEL_REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Rincian Alasan {alasanSelect === 'Alasan lain' ? '*' : '(Opsional)'}
            </label>
            <input
              type="text"
              required={alasanSelect === 'Alasan lain'}
              maxLength={200}
              value={alasanCustom}
              onChange={(e) => setAlasanCustom(e.target.value)}
              placeholder="Tambahkan detail alasan pembatalan..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          {hasBag && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Status Pengembalian Kantong Darah *
              </label>
              <select
                value={statusKembali}
                onChange={(e) => setStatusKembali(e.target.value as CancelReturnStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="tersedia">Tersedia (Kembalikan ke Stok Siap Pakai)</option>
                <option value="karantina">Karantina (Perlu Pemeriksaan Fisik / Suhu)</option>
                <option value="musnah">Musnah (Rusak / Tidak Layak Pakai)</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Catatan Tambahan
            </label>
            <textarea
              rows={2}
              maxLength={400}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Contoh: Suhu kantong saat dikembalikan 4°C, segel utuh..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving ? 'Memproses...' : 'Konfirmasi Pembatalan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
