import { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import {
  AlertTriangle,
  Download,
  Pencil,
  Search,
  SearchCode,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BagStatus,
  BloodBag,
  BloodComponent,
  BloodComponentConfig,
  BloodGroup,
  BloodIssue,
  CrossmatchRecord,
  ImltdResult,
  Rhesus,
} from '../types/bloodBank';
import {
  BLOOD_COMPONENTS,
  BLOOD_GROUPS,
  RHESUS_OPTIONS,
  STORAGE_LOCATIONS,
} from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  addDaysFromDate,
  bagStatusMeta,
  clampStr,
  componentLabel,
  daysUntil,
  exportCsv,
  extractFriendlyError,
  formatShortDate,
  normalizeBagNumber,
} from '../lib/utils';
import { DateInput } from './DateInput';

interface StockManagementViewProps {
  bags: BloodBag[];
  componentConfigs: BloodComponentConfig[];
  crossmatches: CrossmatchRecord[];
  issues: BloodIssue[];
  canEdit: boolean;
  isAdmin: boolean;
  onTraceBag: (nomorKantong: string) => void;
  onRefresh: () => Promise<void>;
}

const STATUS_TABS: { id: 'semua' | BagStatus; label: string }[] = [
  { id: 'semua', label: 'Semua' },
  { id: 'tersedia', label: 'Tersedia' },
  { id: 'reserved', label: 'Terpesan' },
  { id: 'karantina', label: 'Karantina' },
  { id: 'keluar', label: 'Keluar' },
  { id: 'kedaluwarsa', label: 'Kedaluwarsa' },
  { id: 'musnah', label: 'Musnah' },
  { id: 'retur_pmi', label: 'Retur PMI' },
];

export function StockManagementView({
  bags,
  componentConfigs,
  crossmatches,
  issues,
  canEdit,
  isAdmin,
  onTraceBag,
  onRefresh,
}: StockManagementViewProps) {
  const configMap = useMemo(
    () => new Map(componentConfigs.map((c) => [c.code, c])),
    [componentConfigs]
  );

  const getShelfLifeDays = (code: BloodComponent) => {
    const cfg = configMap.get(code);
    if (cfg) return cfg.shelfLifeDays;
    return BLOOD_COMPONENTS.find((c) => c.code === code)?.defaultShelfDays ?? 21;
  };

  const [statusFilter, setStatusFilter] = useState<'semua' | BagStatus>('semua');
  const [golFilter, setGolFilter] = useState<'semua' | BloodGroup>('semua');
  const [compFilter, setCompFilter] = useState<'semua' | BloodComponent>('semua');
  const [search, setSearch] = useState('');

  // Full Edit modal state
  const [editingBag, setEditingBag] = useState<BloodBag | null>(null);
  const [editNomorKantong, setEditNomorKantong] = useState('');
  const [editKomponen, setEditKomponen] = useState<BloodComponent>('PRC');
  const [editGol, setEditGol] = useState<BloodGroup>('O');
  const [editRh, setEditRh] = useState<Rhesus>('+');
  const [editVolume, setEditVolume] = useState('250');
  const [editTglAftap, setEditTglAftap] = useState('');
  const [editTglExpired, setEditTglExpired] = useState('');
  const [editImltd, setEditImltd] = useState<ImltdResult>('non_reaktif');
  const [editStatus, setEditStatus] = useState<BagStatus>('tersedia');
  const [editLokasi, setEditLokasi] = useState('');
  const [editCatatan, setEditCatatan] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<BloodBag | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bags
      .filter((b) => (statusFilter === 'semua' ? true : b.status === statusFilter))
      .filter((b) => (golFilter === 'semua' ? true : b.golonganDarah === golFilter))
      .filter((b) => (compFilter === 'semua' ? true : b.komponen === compFilter))
      .filter((b) => {
        if (!q) return true;
        return (
          b.nomorKantong.toLowerCase().includes(q) ||
          b.asalPmi.toLowerCase().includes(q) ||
          b.reservedPasien.toLowerCase().includes(q) ||
          b.lokasiSimpan.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.tanggalExpired.localeCompare(b.tanggalExpired));
  }, [bags, statusFilter, golFilter, compFilter, search]);

  const stockPagination = useTablePagination(filtered, 10);

  const openEdit = (bag: BloodBag) => {
    setEditingBag(bag);
    setEditNomorKantong(bag.nomorKantong);
    setEditKomponen(bag.komponen);
    setEditGol(bag.golonganDarah);
    setEditRh(bag.rhesus);
    setEditVolume(String(bag.volumeMl));
    setEditTglAftap(bag.tanggalAftap);
    setEditTglExpired(bag.tanggalExpired);
    setEditImltd(bag.hasilImltd);
    setEditStatus(bag.status);
    setEditLokasi(bag.lokasiSimpan);
    setEditCatatan(bag.catatan);
    setFeedback(null);
  };

  const editDuplicateConflict = useMemo(() => {
    if (!editingBag) return null;
    const norm = normalizeBagNumber(editNomorKantong);
    if (!norm) return null;
    return (
      bags.find(
        (b) => b.id !== editingBag.id && normalizeBagNumber(b.nomorKantong) === norm
      ) || null
    );
  }, [editingBag, editNomorKantong, bags]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBag) return;

    const normalizedNo = normalizeBagNumber(editNomorKantong);
    if (!normalizedNo) {
      setFeedback('Nomor kantong wajib diisi.');
      return;
    }
    if (editDuplicateConflict) {
      setFeedback(
        `Nomor kantong ${normalizedNo} sudah digunakan oleh kantong lain (${bagStatusMeta(editDuplicateConflict.status).label}).`
      );
      return;
    }
    const vol = Math.round(Number(editVolume));
    if (Number.isNaN(vol) || vol < 10 || vol > 1000) {
      setFeedback('Volume harus antara 10–1000 mL.');
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        nomorKantong: clampStr(normalizedNo, 64),
        komponen: editKomponen,
        golonganDarah: editGol,
        rhesus: editRh,
        volumeMl: vol,
        tanggalAftap: clampStr(editTglAftap, 32),
        tanggalExpired: clampStr(editTglExpired, 32),
        hasilImltd: editImltd,
        status: editStatus,
        lokasiSimpan: clampStr(editLokasi, 80),
        catatan: clampStr(editCatatan, 500),
        updatedAt: serverTimestamp(),
      };
      if (editStatus === 'tersedia' || editStatus === 'karantina') {
        payload.reservedRequestId = '';
        payload.reservedPasien = '';
      }
      await updateDoc(doc(db, 'blood_bags', editingBag.id), payload);
      setEditingBag(null);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `blood_bags/${editingBag.id}`);
      } catch (wrapped) {
        setFeedback(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  const deleteTargetStats = useMemo(() => {
    if (!deleteTarget) return { xmCount: 0, issueCount: 0, blocked: false };
    const xmCount = crossmatches.filter((x) => x.bagId === deleteTarget.id).length;
    const issueCount = issues.filter((i) => i.bagId === deleteTarget.id).length;
    const blocked =
      !isAdmin && (deleteTarget.status === 'reserved' || deleteTarget.status === 'keluar');
    return { xmCount, issueCount, blocked };
  }, [deleteTarget, crossmatches, issues, isAdmin]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (deleteTargetStats.blocked) {
      setDeleteError(
        'Kantong berstatus Terpesan atau Keluar tidak dapat dihapus oleh petugas biasa.'
      );
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteDoc(doc(db, 'blood_bags', deleteTarget.id));
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `blood_bags/${deleteTarget.id}`);
      } catch (wrapped) {
        setDeleteError(extractFriendlyError(wrapped));
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = () => {
    exportCsv(
      `stok-darah-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'No. Kantong',
        'Komponen',
        'Golongan',
        'Rhesus',
        'Volume (mL)',
        'Asal PMI',
        'Tgl Aftap',
        'Tgl Kedaluwarsa',
        'IMLTD',
        'Status',
        'Lokasi Simpan',
        'Terpesan Untuk',
        'Catatan',
      ],
      filtered.map((b) => [
        b.nomorKantong,
        b.komponen,
        b.golonganDarah,
        b.rhesus,
        b.volumeMl,
        b.asalPmi,
        formatShortDate(b.tanggalAftap),
        formatShortDate(b.tanggalExpired),
        b.hasilImltd,
        b.status,
        b.lokasiSimpan,
        b.reservedPasien,
        b.catatan,
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 lg:pb-0">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Ekspor CSV
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor kantong, asal PMI, pasien, atau lokasi kulkas..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
            />
          </div>
          <select
            value={golFilter}
            onChange={(e) => setGolFilter(e.target.value as 'semua' | BloodGroup)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="semua">Semua Golongan</option>
            {BLOOD_GROUPS.map((g) => (
              <option key={g} value={g}>
                Golongan {g}
              </option>
            ))}
          </select>
          <select
            value={compFilter}
            onChange={(e) => setCompFilter(e.target.value as 'semua' | BloodComponent)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="semua">Semua Komponen</option>
            {BLOOD_COMPONENTS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.shortLabel} — {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-slate-500">
            Tidak ada kantong darah yang sesuai dengan filter pencarian.
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={stockPagination.limit}
              onLimitChange={stockPagination.setLimit}
              totalItems={stockPagination.totalItems}
              startIndex={stockPagination.startIndex}
              endIndex={stockPagination.endIndex}
              page={stockPagination.page}
              totalPages={stockPagination.totalPages}
              onPageChange={stockPagination.setPage}
              label="kantong"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium">No. Kantong</th>
                  <th className="py-3 px-3 text-left font-medium">Komponen</th>
                  <th className="py-3 px-3 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">Gol/Rh</th>
                  <th className="py-3 px-3 text-right font-medium">Volume</th>
                  <th className="py-3 px-3 text-left font-medium">Kedaluwarsa (FEFO)</th>
                  <th className="py-3 px-3 text-left font-medium">IMLTD</th>
                  <th className="py-3 px-3 text-left font-medium">Lokasi / Keterangan</th>
                  <th className="py-3 px-3 text-left font-medium">Status</th>
                  <th className="py-3 px-4 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stockPagination.visibleItems.map((bag) => {
                  const st = bagStatusMeta(bag.status);
                  const dLeft = daysUntil(bag.tanggalExpired);
                  const isTerminal =
                    bag.status === 'keluar' ||
                    bag.status === 'musnah' ||
                    bag.status === 'retur_pmi';
                  const canEditRow = canEdit && (!isTerminal || isAdmin);
                  const canDeleteRow =
                    canEdit &&
                    (isAdmin || (bag.status !== 'reserved' && bag.status !== 'keluar'));

                  return (
                    <tr key={bag.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-mono font-medium text-slate-900 whitespace-nowrap">
                          {bag.nomorKantong}
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-[180px]">
                          {bag.asalPmi}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-800 whitespace-nowrap">
                        {componentLabel(bag.komponen)}
                      </td>
                      <td className="py-3 px-3 font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                        {bag.golonganDarah}
                        {bag.rhesus}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {bag.volumeMl} mL
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-800">
                          {formatShortDate(bag.tanggalExpired)}
                        </div>
                        {bag.status === 'tersedia' && (
                          <div
                            className={`text-xs ${
                              dLeft < 0
                                ? 'text-red-700 font-medium'
                                : dLeft <= 7
                                  ? 'text-amber-700 font-medium'
                                  : 'text-slate-500'
                            }`}
                          >
                            {dLeft < 0
                              ? `Lewat ${Math.abs(dLeft)} hari`
                              : dLeft === 0
                                ? 'Hari ini'
                                : `Sisa ${dLeft} hari`}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs whitespace-nowrap">
                        <span
                          className={
                            bag.hasilImltd === 'reaktif'
                              ? 'text-red-700 font-semibold'
                              : 'text-slate-600'
                          }
                        >
                          {bag.hasilImltd === 'reaktif' ? 'Reaktif' : 'Non-Reaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        <div>{bag.lokasiSimpan || '-'}</div>
                        {bag.reservedPasien && (
                          <div className="text-sky-700">Untuk: {bag.reservedPasien}</div>
                        )}
                      </td>
                      <td className={`py-3 px-3 text-xs font-medium whitespace-nowrap ${st.colorClass}`}>
                        {st.label}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onTraceBag(bag.nomorKantong)}
                            title="Telusur riwayat kantong"
                            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <SearchCode className="w-3.5 h-3.5" />
                            Telusur
                          </button>
                          {canEditRow && (
                            <button
                              type="button"
                              onClick={() => openEdit(bag)}
                              title="Edit kantong darah"
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          {canDeleteRow && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTarget(bag);
                                setDeleteError(null);
                              }}
                              title="Hapus kantong darah"
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Hapus
                            </button>
                          )}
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

      {/* Modal: Edit Blood Bag */}
      {editingBag && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Edit Data Kantong Darah
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Asal: {editingBag.asalPmi}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingBag(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="overflow-y-auto p-6 space-y-4">
              {feedback && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {feedback}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nomor Kantong (Unik) *
                </label>
                <input
                  required
                  maxLength={64}
                  value={editNomorKantong}
                  onChange={(e) => setEditNomorKantong(e.target.value.toUpperCase())}
                  onBlur={(e) => setEditNomorKantong(normalizeBagNumber(e.target.value))}
                  className={`w-full px-3 py-2 text-sm font-mono border rounded-lg ${
                    editDuplicateConflict ? 'border-red-500 text-red-800' : 'border-slate-200'
                  }`}
                />
                {editDuplicateConflict && (
                  <p className="text-[11px] text-red-700 mt-1 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>
                      Nomor ini sudah dipakai kantong lain ({bagStatusMeta(editDuplicateConflict.status).label}).
                    </span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Komponen
                  </label>
                  <select
                    value={editKomponen}
                    onChange={(e) => {
                      const nextComp = e.target.value as BloodComponent;
                      setEditKomponen(nextComp);
                      if (editTglAftap) {
                        setEditTglExpired(addDaysFromDate(editTglAftap, getShelfLifeDays(nextComp)));
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {BLOOD_COMPONENTS.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.shortLabel} — {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Golongan
                  </label>
                  <select
                    value={editGol}
                    onChange={(e) => setEditGol(e.target.value as BloodGroup)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {BLOOD_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rhesus
                  </label>
                  <select
                    value={editRh}
                    onChange={(e) => setEditRh(e.target.value as Rhesus)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {RHESUS_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Volume (mL) *
                  </label>
                  <input
                    type="number"
                    required
                    min={10}
                    max={1000}
                    value={editVolume}
                    onChange={(e) => setEditVolume(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tgl Aftap *
                  </label>
                  <DateInput
                    required
                    value={editTglAftap}
                    onChange={(nextAftap) => {
                      setEditTglAftap(nextAftap);
                      if (nextAftap && nextAftap.length === 10) {
                        setEditTglExpired(
                          addDaysFromDate(nextAftap, getShelfLifeDays(editKomponen))
                        );
                      }
                    }}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kedaluwarsa *
                  </label>
                  <DateInput
                    required
                    value={editTglExpired}
                    onChange={setEditTglExpired}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                  <p className="text-[11px] text-slate-500 mt-1 font-mono">
                    Otomatis +{getShelfLifeDays(editKomponen)} hr dari tgl aftap
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hasil IMLTD
                  </label>
                  <select
                    value={editImltd}
                    onChange={(e) => setEditImltd(e.target.value as ImltdResult)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="non_reaktif">Non-Reaktif</option>
                    <option value="reaktif">Reaktif</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status Inventaris
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as BagStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="tersedia">Tersedia (Siap Crossmatch)</option>
                    <option value="karantina">Karantina (Tahan)</option>
                    <option value="kedaluwarsa">Kedaluwarsa</option>
                    <option value="musnah">Musnah / Afkir</option>
                    <option value="retur_pmi">Retur ke UTD PMI</option>
                    {editingBag.status === 'reserved' && (
                      <option value="reserved">Terpesan</option>
                    )}
                    {isAdmin && editingBag.status === 'keluar' && (
                      <option value="keluar">Keluar</option>
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Lokasi Penyimpanan
                </label>
                <select
                  value={editLokasi}
                  onChange={(e) => setEditLokasi(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {STORAGE_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan / Alasan Perubahan
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={editCatatan}
                  onChange={(e) => setEditCatatan(e.target.value)}
                  placeholder="Contoh: Koreksi golongan darah / retur PMI / kerusakan segel..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingBag(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || Boolean(editDuplicateConflict)}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Delete Blood Bag */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-red-700" />
                <h3 className="text-base font-semibold text-slate-900">Hapus Kantong Darah</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {deleteError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {deleteError}
                </div>
              )}

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
                <div>
                  No. Kantong:{' '}
                  <strong className="font-mono text-slate-900">{deleteTarget.nomorKantong}</strong>
                </div>
                <div>
                  Komponen / Gol:{' '}
                  <strong className="text-slate-900">
                    {componentLabel(deleteTarget.komponen)} {deleteTarget.golonganDarah}
                    {deleteTarget.rhesus}
                  </strong>
                </div>
                <div>
                  Status:{' '}
                  <strong className="text-slate-900">
                    {bagStatusMeta(deleteTarget.status).label}
                  </strong>
                </div>
              </div>

              {deleteTargetStats.blocked ? (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <span>
                    Kantong berstatus Terpesan atau Keluar tidak dapat dihapus. Batalkan
                    crossmatch terkait terlebih dahulu atau hubungi admin UTDRS.
                  </span>
                </div>
              ) : (
                <div className="text-xs text-slate-600 space-y-2 leading-relaxed">
                  <p>
                    Tindakan ini akan menghapus kantong darah secara permanen dari stok. Nomor
                    kantong akan tersedia kembali jika perlu diinput ulang.
                  </p>
                  {(deleteTargetStats.xmCount > 0 || deleteTargetStats.issueCount > 0) && (
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        Kantong ini memiliki riwayat {deleteTargetStats.xmCount} crossmatch dan{' '}
                        {deleteTargetStats.issueCount} pengeluaran yang tercatat. Pastikan Anda
                        yakin sebelum menghapus.
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                {!deleteTargetStats.blocked && (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleConfirmDelete}
                    className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    {deleting ? 'Menghapus...' : 'Konfirmasi Hapus'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
