import { useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import { Plus, X } from 'lucide-react';
import type { ColdStorageLog, ShiftType, StorageType } from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  clampStr,
  extractFriendlyError,
  formatDateTime,
  generateDocId,
  storageTypeLabel,
  tempStatusFromReading,
  todayIsoDate,
} from '../lib/utils';

interface ColdStorageViewProps {
  logs: ColdStorageLog[];
  uid: string;
  staffName: string;
  canEdit: boolean;
  onRefresh: () => Promise<void>;
}

const DEVICES: { nama: string; jenis: StorageType; target: string }[] = [
  { nama: 'BBR-01', jenis: 'blood_bank_refrigerator', target: '2–6°C' },
  { nama: 'BBR-02', jenis: 'blood_bank_refrigerator', target: '2–6°C' },
  { nama: 'BBR-03', jenis: 'blood_bank_refrigerator', target: '2–6°C' },
  { nama: 'Agitator-01', jenis: 'platelet_agitator', target: '20–24°C' },
  { nama: 'Freezer-01', jenis: 'freezer_ffp', target: '≤ -18°C' },
  { nama: 'Coolbox-01', jenis: 'coolbox', target: '2–6°C' },
];

export function ColdStorageView({
  logs,
  uid,
  staffName,
  canEdit,
  onRefresh,
}: ColdStorageViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const logPagination = useTablePagination(logs, 10);
  const [namaAlat, setNamaAlat] = useState('BBR-01');
  const [suhuC, setSuhuC] = useState('4.0');
  const [shift, setShift] = useState<ShiftType>('pagi');
  const [petugas, setPetugas] = useState(staffName);
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedDevice = DEVICES.find((d) => d.nama === namaAlat) || DEVICES[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericTemp = Number(suhuC);
    if (Number.isNaN(numericTemp) || numericTemp < -60 || numericTemp > 50) {
      setErrorMsg('Suhu harus berada dalam rentang -60°C hingga 50°C.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    const logId = generateDocId('log');
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    try {
      await setDoc(doc(db, 'cold_storage_logs', logId), {
        namaAlat: selectedDevice.nama,
        jenisAlat: selectedDevice.jenis,
        suhuC: numericTemp,
        statusSuhu: tempStatusFromReading(selectedDevice.jenis, numericTemp),
        shift,
        petugas: clampStr(petugas || staffName, 100),
        waktuCatat: `${todayIsoDate()} ${hh}:${mm}`,
        catatan: clampStr(catatan, 300),
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setModalOpen(false);
      setCatatan('');
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `cold_storage_logs/${logId}`);
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Pemantauan rutin suhu cold chain per shift untuk menjaga mutu komponen darah.
        </p>
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              setPetugas(staffName);
              setErrorMsg(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Catat Suhu Baru
          </button>
        )}
      </div>

      {/* Latest status per device */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {DEVICES.map((dev) => {
          const latest = logs.find((l) => l.namaAlat === dev.nama);
          return (
            <div key={dev.nama} className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{dev.nama}</h3>
                  <p className="text-xs text-slate-500">
                    {storageTypeLabel(dev.jenis)} · {dev.target}
                  </p>
                </div>
                {latest && (
                  <span
                    className={`text-xs font-medium capitalize ${
                      latest.statusSuhu === 'normal'
                        ? 'text-emerald-700'
                        : latest.statusSuhu === 'peringatan'
                          ? 'text-amber-700'
                          : 'text-red-700'
                    }`}
                  >
                    {latest.statusSuhu}
                  </span>
                )}
              </div>
              <p className="text-2xl font-mono tabular-nums font-semibold text-slate-900 mt-3">
                {latest ? `${latest.suhuC.toFixed(1)} °C` : '—'}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono">
                {latest ? formatDateTime(latest.waktuCatat) : 'Belum ada catatan'}
              </p>
            </div>
          );
        })}
      </div>

      {/* Log history table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {logs.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-slate-500">
            Belum ada log suhu tersimpan.
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={logPagination.limit}
              onLimitChange={logPagination.setLimit}
              totalItems={logPagination.totalItems}
              startIndex={logPagination.startIndex}
              endIndex={logPagination.endIndex}
              page={logPagination.page}
              totalPages={logPagination.totalPages}
              onPageChange={logPagination.setPage}
              label="catatan suhu"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium">Waktu</th>
                  <th className="py-3 px-3 text-left font-medium">Alat</th>
                  <th className="py-3 px-3 text-left font-medium">Shift</th>
                  <th className="py-3 px-3 text-right font-medium">Suhu</th>
                  <th className="py-3 px-3 text-left font-medium">Status</th>
                  <th className="py-3 px-3 text-left font-medium">Petugas</th>
                  <th className="py-3 px-4 text-left font-medium">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logPagination.visibleItems.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {formatDateTime(log.waktuCatat)}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-900">{log.namaAlat}</td>
                    <td className="py-3 px-3 text-xs capitalize text-slate-600">{log.shift}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {log.suhuC.toFixed(1)} °C
                    </td>
                    <td
                      className={`py-3 px-3 text-xs font-medium capitalize ${
                        log.statusSuhu === 'normal'
                          ? 'text-emerald-700'
                          : log.statusSuhu === 'peringatan'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {log.statusSuhu}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600">{log.petugas}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">{log.catatan || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Catat Suhu Cold Chain</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {errorMsg}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Alat
                </label>
                <select
                  value={namaAlat}
                  onChange={(e) => setNamaAlat(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {DEVICES.map((d) => (
                    <option key={d.nama} value={d.nama}>
                      {d.nama} ({storageTypeLabel(d.jenis)} · {d.target})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pembacaan Suhu (°C) *
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={suhuC}
                    onChange={(e) => setSuhuC(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Shift</label>
                  <select
                    value={shift}
                    onChange={(e) => setShift(e.target.value as ShiftType)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="pagi">Pagi</option>
                    <option value="sore">Sore</option>
                    <option value="malam">Malam</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Petugas *</label>
                <input
                  required
                  maxLength={100}
                  value={petugas}
                  onChange={(e) => setPetugas(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                <input
                  maxLength={300}
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder="Contoh: Alarm berfungsi normal"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Log Suhu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
