import { useState } from 'react';
import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { BloodComponentConfig, BloodGroup } from '../types/bloodBank';
import { BLOOD_GROUPS, STORAGE_LOCATIONS } from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  clampStr,
  extractFriendlyError,
  getDefaultComponentConfigs,
} from '../lib/utils';

interface BloodComponentsViewProps {
  configs: BloodComponentConfig[];
  uid: string;
  canEdit: boolean;
  onRefresh: () => Promise<void>;
}

const DEFAULT_MAP = new Map(getDefaultComponentConfigs().map((c) => [c.code, c]));

function formatShelfLife(days: number): string {
  if (days === 365) return '365 hari (1 tahun)';
  if (days === 366) return '366 hari (1 tahun)';
  return `${days} hari`;
}

export function BloodComponentsView({
  configs,
  uid,
  canEdit,
  onRefresh,
}: BloodComponentsViewProps) {
  const [editing, setEditing] = useState<BloodComponentConfig | null>(null);
  const [shelfLifeDays, setShelfLifeDays] = useState('21');
  const [defaultVolume, setDefaultVolume] = useState('250');
  const [tempRange, setTempRange] = useState('2–6°C');
  const [defaultStorage, setDefaultStorage] = useState(STORAGE_LOCATIONS[0]);
  const [compatA, setCompatA] = useState<BloodGroup[]>(['A', 'O']);
  const [compatB, setCompatB] = useState<BloodGroup[]>(['B', 'O']);
  const [compatAB, setCompatAB] = useState<BloodGroup[]>(['AB', 'A', 'B', 'O']);
  const [compatO, setCompatO] = useState<BloodGroup[]>(['O']);
  const [saving, setSaving] = useState(false);
  const [resettingAll, setResettingAll] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const compPagination = useTablePagination(configs, 10);

  const openEdit = (cfg: BloodComponentConfig) => {
    setEditing(cfg);
    setShelfLifeDays(String(cfg.shelfLifeDays));
    setDefaultVolume(String(cfg.defaultVolume));
    setTempRange(cfg.tempRange);
    setDefaultStorage(cfg.defaultStorage);
    setCompatA([...cfg.compatA]);
    setCompatB([...cfg.compatB]);
    setCompatAB([...cfg.compatAB]);
    setCompatO([...cfg.compatO]);
    setErrorMsg(null);
  };

  const toggleGroup = (
    current: BloodGroup[],
    setter: (next: BloodGroup[]) => void,
    donor: BloodGroup
  ) => {
    if (current.includes(donor)) {
      setter(current.filter((g) => g !== donor));
    } else {
      const order: BloodGroup[] = ['A', 'B', 'AB', 'O'];
      const next = [...current, donor].sort((a, b) => order.indexOf(a) - order.indexOf(b));
      setter(next);
    }
  };

  const handleResetSingle = () => {
    if (!editing) return;
    const def = DEFAULT_MAP.get(editing.code);
    if (!def) return;
    setShelfLifeDays(String(def.shelfLifeDays));
    setDefaultVolume(String(def.defaultVolume));
    setTempRange(def.tempRange);
    setDefaultStorage(def.defaultStorage);
    setCompatA([...def.compatA]);
    setCompatB([...def.compatB]);
    setCompatAB([...def.compatAB]);
    setCompatO([...def.compatO]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;

    const daysVal = Math.round(Number(shelfLifeDays));
    if (Number.isNaN(daysVal) || daysVal < 1 || daysVal > 3650) {
      setErrorMsg('Masa simpan harus antara 1 hingga 3650 hari.');
      return;
    }
    const volVal = Math.round(Number(defaultVolume));
    if (Number.isNaN(volVal) || volVal < 10 || volVal > 1000) {
      setErrorMsg('Volume bawaan harus antara 10 hingga 1000 mL.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await setDoc(doc(db, 'blood_components', editing.code), {
        code: editing.code,
        shortLabel: clampStr(editing.shortLabel, 24),
        label: clampStr(editing.label, 80),
        tempRange: clampStr(tempRange, 32),
        defaultVolume: volVal,
        shelfLifeDays: daysVal,
        defaultStorage: clampStr(defaultStorage, 80),
        compatA,
        compatB,
        compatAB,
        compatO,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
      setEditing(null);
      setNotice(`Pengaturan komponen ${editing.shortLabel} berhasil disimpan.`);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `blood_components/${editing.code}`);
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetAllDefaults = async () => {
    setResettingAll(true);
    setNotice(null);
    try {
      const defaults = getDefaultComponentConfigs();
      const batch = writeBatch(db);
      for (const cfg of defaults) {
        batch.set(doc(db, 'blood_components', cfg.code), {
          code: cfg.code,
          shortLabel: cfg.shortLabel,
          label: cfg.label,
          tempRange: cfg.tempRange,
          defaultVolume: cfg.defaultVolume,
          shelfLifeDays: cfg.shelfLifeDays,
          defaultStorage: cfg.defaultStorage,
          compatA: cfg.compatA,
          compatB: cfg.compatB,
          compatAB: cfg.compatAB,
          compatO: cfg.compatO,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setNotice(
        'Seluruh pengaturan komponen darah dikembalikan ke standar (PRC 21 hari, FFP & Cryo 365 hari).'
      );
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'blood_components');
      } catch (wrapped) {
        setNotice(extractFriendlyError(wrapped));
      }
    } finally {
      setResettingAll(false);
    }
  };

  const compatRows: {
    patient: BloodGroup;
    selected: BloodGroup[];
    setter: (next: BloodGroup[]) => void;
  }[] = [
    { patient: 'A', selected: compatA, setter: setCompatA },
    { patient: 'B', selected: compatB, setter: setCompatB },
    { patient: 'AB', selected: compatAB, setter: setCompatAB },
    { patient: 'O', selected: compatO, setter: setCompatO },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Atur masa simpan (hari) untuk perhitungan otomatis tanggal kedaluwarsa dari tanggal
          aftap, serta aturan golongan darah donor yang diizinkan masuk ke golongan pasien.
        </p>
        {canEdit && (
          <button
            type="button"
            disabled={resettingAll}
            onClick={handleResetAllDefaults}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {resettingAll ? 'Mereset...' : 'Reset Semua ke Standar'}
          </button>
        )}
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <TableRowLimitBar
          limit={compPagination.limit}
          onLimitChange={compPagination.setLimit}
          totalItems={compPagination.totalItems}
          startIndex={compPagination.startIndex}
          endIndex={compPagination.endIndex}
          page={compPagination.page}
          totalPages={compPagination.totalPages}
          onPageChange={compPagination.setPage}
          label="komponen"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Komponen Darah</th>
                <th className="py-3 px-3 text-left font-medium">Masa Simpan</th>
                <th className="py-3 px-3 text-right font-medium">Vol. Bawaan</th>
                <th className="py-3 px-3 text-left font-medium">Suhu &amp; Lokasi</th>
                <th className="py-3 px-3 text-left font-medium">
                  Aturan Kompatibilitas (Pasien ← Donor)
                </th>
                {canEdit && <th className="py-3 px-4 text-right font-medium">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {compPagination.visibleItems.map((cfg) => (
                <tr key={cfg.code} className="hover:bg-slate-50">
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <div className="font-semibold text-slate-900">{cfg.shortLabel}</div>
                    <div className="text-xs text-slate-500">{cfg.label}</div>
                  </td>
                  <td className="py-3.5 px-3 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                    {formatShelfLife(cfg.shelfLifeDays)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {cfg.defaultVolume} mL
                  </td>
                  <td className="py-3.5 px-3 text-xs text-slate-600">
                    <div className="font-medium text-slate-800">{cfg.tempRange}</div>
                    <div className="text-slate-500">{cfg.defaultStorage}</div>
                  </td>
                  <td className="py-3.5 px-3 text-xs text-slate-700">
                    <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono">
                      <span>
                        <strong className="text-slate-900">A</strong> ←{' '}
                        {cfg.compatA.length > 0 ? cfg.compatA.join(', ') : '-'}
                      </span>
                      <span>
                        <strong className="text-slate-900">B</strong> ←{' '}
                        {cfg.compatB.length > 0 ? cfg.compatB.join(', ') : '-'}
                      </span>
                      <span>
                        <strong className="text-slate-900">AB</strong> ←{' '}
                        {cfg.compatAB.length > 0 ? cfg.compatAB.join(', ') : '-'}
                      </span>
                      <span>
                        <strong className="text-slate-900">O</strong> ←{' '}
                        {cfg.compatO.length > 0 ? cfg.compatO.join(', ') : '-'}
                      </span>
                    </div>
                  </td>
                  {canEdit && (
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEdit(cfg)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        Atur
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Edit Component Config */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Atur Komponen: {editing.shortLabel}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{editing.label}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="overflow-y-auto p-6 space-y-5">
              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Masa Simpan (Hari) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={3650}
                    value={shelfLifeDays}
                    onChange={(e) => setShelfLifeDays(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Otomatis dihitung dari tgl aftap
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Volume Bawaan (mL) *
                  </label>
                  <input
                    type="number"
                    required
                    min={10}
                    max={1000}
                    value={defaultVolume}
                    onChange={(e) => setDefaultVolume(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rentang Suhu
                  </label>
                  <input
                    maxLength={32}
                    value={tempRange}
                    onChange={(e) => setTempRange(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Lokasi Penyimpanan Bawaan
                </label>
                <select
                  value={defaultStorage}
                  onChange={(e) => setDefaultStorage(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {STORAGE_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              {/* ABO Compatibility Matrix */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Matriks Kompatibilitas Golongan Darah ABO
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Centang golongan darah <strong>donor</strong> yang diizinkan masuk ke setiap
                    golongan darah <strong>pasien</strong>.
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">Golongan Pasien</th>
                        {BLOOD_GROUPS.map((donor) => (
                          <th key={donor} className="py-2.5 px-3 text-center font-medium">
                            Donor {donor}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {compatRows.map((row) => (
                        <tr key={row.patient} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                            Pasien Gol. {row.patient}
                          </td>
                          {BLOOD_GROUPS.map((donor) => {
                            const checked = row.selected.includes(donor);
                            return (
                              <td key={donor} className="py-2.5 px-3 text-center">
                                <label className="inline-flex items-center justify-center cursor-pointer p-1">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      toggleGroup(row.selected, row.setter, donor)
                                    }
                                    className="w-4 h-4 accent-red-700 cursor-pointer"
                                  />
                                </label>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={handleResetSingle}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Standar
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
