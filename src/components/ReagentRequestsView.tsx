import { useState } from 'react';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Download, Plus, Printer, Trash2, X } from 'lucide-react';
import {
  PMI_SOURCES,
  type ReagentKind,
  type ReagentRequest,
  type ReagentRequestStatus,
  type RequestUrgency,
} from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  clampStr,
  exportCsv,
  extractFriendlyError,
  formatShortDate,
  generateDocId,
  generateRefNumber,
  nowTimeHHMM,
  todayIsoDate,
} from '../lib/utils';
import { DateInput } from './DateInput';

interface ReagentRequestsViewProps {
  items: ReagentRequest[];
  uid: string;
  staffName: string;
  canEdit: boolean;
  onRefresh: () => Promise<void>;
}

const KIND_LABELS: Record<ReagentKind, string> = {
  sel_panel: 'Sel Panel',
  tsell_abo: 'T-Cell ABO',
  keduanya: 'Sel Panel & T-Cell ABO',
};

const STATUS_LABELS: Record<ReagentRequestStatus, string> = {
  diajukan: 'Diajukan',
  diproses: 'Diproses',
  diterima: 'Diterima',
  dibatalkan: 'Dibatalkan',
};

export function ReagentRequestsView({
  items,
  uid,
  staffName,
  canEdit,
  onRefresh,
}: ReagentRequestsViewProps) {
  const today = todayIsoDate();
  const [modalOpen, setModalOpen] = useState(false);
  const reagentPagination = useTablePagination(items, 10);
  const [editing, setEditing] = useState<ReagentRequest | null>(null);
  const [previewItem, setPreviewItem] = useState<ReagentRequest | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReagentRequest | null>(null);

  const [tanggal, setTanggal] = useState(today);
  const [jam, setJam] = useState(nowTimeHHMM());
  const [jenis, setJenis] = useState<ReagentKind>('keduanya');
  const [jumlahSelPanel, setJumlahSelPanel] = useState(1);
  const [jumlahTsellAbo, setJumlahTsellAbo] = useState(1);
  const [satuan, setSatuan] = useState('set');
  const [tujuanPmi, setTujuanPmi] = useState(PMI_SOURCES[0]);
  const [sifat, setSifat] = useState<RequestUrgency>('rutin');
  const [status, setStatus] = useState<ReagentRequestStatus>('diajukan');
  const [tanggalTerima, setTanggalTerima] = useState('');
  const [lotReagensia, setLotReagensia] = useState('');
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openCreate = () => {
    setEditing(null);
    setTanggal(today);
    setJam(nowTimeHHMM());
    setJenis('keduanya');
    setJumlahSelPanel(1);
    setJumlahTsellAbo(1);
    setSatuan('set');
    setTujuanPmi(PMI_SOURCES[0]);
    setSifat('rutin');
    setStatus('diajukan');
    setTanggalTerima('');
    setLotReagensia('');
    setCatatan('');
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEdit = (item: ReagentRequest) => {
    setEditing(item);
    setTanggal(item.tanggalPermintaan);
    setJam(item.jamPermintaan);
    setJenis(item.jenisReagensia);
    setJumlahSelPanel(item.jumlahSelPanel);
    setJumlahTsellAbo(item.jumlahTsellAbo);
    setSatuan(item.satuan);
    setTujuanPmi(item.tujuanPmi);
    setSifat(item.sifat);
    setStatus(item.status);
    setTanggalTerima(item.tanggalTerima);
    setLotReagensia(item.lotReagensia);
    setCatatan(item.catatan);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const qtyPanel = jenis === 'tsell_abo' ? 0 : Math.max(0, Math.round(jumlahSelPanel));
    const qtyTsell = jenis === 'sel_panel' ? 0 : Math.max(0, Math.round(jumlahTsellAbo));
    if (qtyPanel === 0 && qtyTsell === 0) {
      setErrorMsg('Jumlah reagensia minimal 1 untuk jenis yang dipilih.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateDoc(doc(db, 'reagent_requests', editing.id), {
          jenisReagensia: jenis,
          jumlahSelPanel: qtyPanel,
          jumlahTsellAbo: qtyTsell,
          satuan: clampStr(satuan || 'set', 32),
          tujuanPmi: clampStr(tujuanPmi, 120),
          sifat,
          status,
          tanggalTerima,
          lotReagensia: clampStr(lotReagensia, 100),
          catatan: clampStr(catatan, 500),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Permintaan reagensia ${editing.nomorPermintaan} berhasil diperbarui.`);
      } else {
        const id = generateDocId('rg');
        const nomorPermintaan = generateRefNumber('RGN');
        await setDoc(doc(db, 'reagent_requests', id), {
          nomorPermintaan,
          tanggalPermintaan: tanggal,
          jamPermintaan: jam,
          jenisReagensia: jenis,
          jumlahSelPanel: qtyPanel,
          jumlahTsellAbo: qtyTsell,
          satuan: clampStr(satuan || 'set', 32),
          tujuanPmi: clampStr(tujuanPmi, 120),
          peminta: clampStr(staffName, 100),
          sifat,
          status,
          tanggalTerima,
          lotReagensia: clampStr(lotReagensia, 100),
          catatan: clampStr(catatan, 500),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Permintaan reagensia ${nomorPermintaan} berhasil diajukan.`);
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          editing ? OperationType.UPDATE : OperationType.CREATE,
          'reagent_requests'
        );
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDoc(doc(db, 'reagent_requests', deleteTarget.id));
      setDeleteTarget(null);
      setNotice('Permintaan reagensia berhasil dihapus.');
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `reagent_requests/${deleteTarget.id}`);
      } catch (wrapped) {
        setNotice(extractFriendlyError(wrapped));
      }
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Catat permintaan dan penerimaan reagensia <strong>Sel Panel</strong> serta{' '}
          <strong>T-Cell ABO</strong> untuk pemeriksaan screening dan konfirmasi golongan darah.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              exportCsv(
                `permintaan-reagensia-${today}.csv`,
                [
                  'No. Permintaan',
                  'Tanggal',
                  'Jenis Reagensia',
                  'Jml Sel Panel',
                  'Jml T-Cell ABO',
                  'Satuan',
                  'Tujuan',
                  'Peminta',
                  'Status',
                  'Lot',
                  'Tgl Terima',
                ],
                items.map((r) => [
                  r.nomorPermintaan,
                  formatShortDate(r.tanggalPermintaan),
                  KIND_LABELS[r.jenisReagensia],
                  r.jumlahSelPanel,
                  r.jumlahTsellAbo,
                  r.satuan,
                  r.tujuanPmi,
                  r.peminta,
                  STATUS_LABELS[r.status],
                  r.lotReagensia,
                  r.tanggalTerima ? formatShortDate(r.tanggalTerima) : '',
                ])
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Ekspor CSV
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Buat Permintaan
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {notice}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {items.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Belum ada permintaan reagensia Sel Panel atau T-Cell ABO.
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={reagentPagination.limit}
              onLimitChange={reagentPagination.setLimit}
              totalItems={reagentPagination.totalItems}
              startIndex={reagentPagination.startIndex}
              endIndex={reagentPagination.endIndex}
              page={reagentPagination.page}
              totalPages={reagentPagination.totalPages}
              onPageChange={reagentPagination.setPage}
              label="permintaan"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium">No. Permintaan / Tanggal</th>
                  <th className="py-3 px-3 text-left font-medium">Jenis Reagensia</th>
                  <th className="py-3 px-3 text-left font-medium">Jumlah</th>
                  <th className="py-3 px-3 text-left font-medium">Tujuan PMI / Supplier</th>
                  <th className="py-3 px-3 text-left font-medium">Status / Lot</th>
                  <th className="py-3 px-4 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reagentPagination.visibleItems.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900">
                        {item.nomorPermintaan}
                      </div>
                      <div className="font-mono text-slate-500">
                        {formatShortDate(item.tanggalPermintaan)} · {item.jamPermintaan}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <div className="font-medium text-slate-900">
                        {KIND_LABELS[item.jenisReagensia]}
                      </div>
                      <div className="text-[11px] uppercase text-slate-500">{item.sifat}</div>
                    </td>
                    <td className="py-3 px-3 text-xs font-mono text-slate-700 whitespace-nowrap">
                      {item.jumlahSelPanel > 0 && (
                        <div>
                          Sel Panel: {item.jumlahSelPanel} {item.satuan}
                        </div>
                      )}
                      {item.jumlahTsellAbo > 0 && (
                        <div>
                          T-Cell ABO: {item.jumlahTsellAbo} {item.satuan}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-700">{item.tujuanPmi}</td>
                    <td className="py-3 px-3 text-xs">
                      <div className="font-semibold text-slate-800">
                        {STATUS_LABELS[item.status]}
                      </div>
                      {item.lotReagensia && (
                        <div className="font-mono text-[11px] text-slate-500">
                          Lot: {item.lotReagensia}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewItem(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                      >
                        <Printer className="w-3 h-3" />
                        Cetak
                      </button>
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            className="px-2.5 py-1 text-xs text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="p-1.5 text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer align-middle"
                            aria-label="Hapus permintaan reagensia"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Permintaan Reagensia' : 'Permintaan Reagensia Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 overflow-y-auto space-y-3.5">
              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal</label>
                  <DateInput
                    compact
                    disabled={Boolean(editing)}
                    value={tanggal}
                    onChange={setTanggal}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jam</label>
                  <input
                    type="time"
                    disabled={Boolean(editing)}
                    value={jam}
                    onChange={(e) => setJam(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jenis Reagensia
                  </label>
                  <select
                    value={jenis}
                    onChange={(e) => setJenis(e.target.value as ReagentKind)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="keduanya">Sel Panel &amp; T-Cell ABO</option>
                    <option value="sel_panel">Sel Panel saja</option>
                    <option value="tsell_abo">T-Cell ABO saja</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sifat</label>
                  <select
                    value={sifat}
                    onChange={(e) => setSifat(e.target.value as RequestUrgency)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="rutin">Rutin</option>
                    <option value="urgent">Urgent</option>
                    <option value="cito">CITO</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jml Sel Panel
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    disabled={jenis === 'tsell_abo'}
                    value={jenis === 'tsell_abo' ? 0 : jumlahSelPanel}
                    onChange={(e) => setJumlahSelPanel(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jml T-Cell ABO
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    disabled={jenis === 'sel_panel'}
                    value={jenis === 'sel_panel' ? 0 : jumlahTsellAbo}
                    onChange={(e) => setJumlahTsellAbo(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Satuan</label>
                  <select
                    value={satuan}
                    onChange={(e) => setSatuan(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="set">set</option>
                    <option value="vial">vial</option>
                    <option value="botol">botol</option>
                    <option value="box">box</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tujuan PMI / Supplier *
                </label>
                <input
                  required
                  list="reagent-pmi-list"
                  value={tujuanPmi}
                  onChange={(e) => setTujuanPmi(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <datalist id="reagent-pmi-list">
                  {PMI_SOURCES.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ReagentRequestStatus)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="diajukan">Diajukan</option>
                    <option value="diproses">Diproses</option>
                    <option value="diterima">Diterima</option>
                    <option value="dibatalkan">Dibatalkan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tgl Terima</label>
                  <DateInput
                    compact
                    value={tanggalTerima}
                    onChange={setTanggalTerima}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. Lot</label>
                  <input
                    maxLength={100}
                    value={lotReagensia}
                    onChange={(e) => setLotReagensia(e.target.value)}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Permintaan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Preview */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full overflow-hidden shadow-xl">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between print:hidden">
              <span className="text-sm font-semibold text-slate-900">
                Preview Permintaan Reagensia
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs text-white bg-slate-900 rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Cetak
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-6 space-y-4 text-sm">
              <div className="border-b border-slate-300 pb-3">
                <h4 className="font-bold text-slate-900">
                  FORMULIR PERMINTAAN REAGENSIA — UTDRS RS TIARA BEKASI
                </h4>
                <p className="text-xs font-mono text-slate-600 mt-1">
                  No: {previewItem.nomorPermintaan} · Tanggal:{' '}
                  {formatShortDate(previewItem.tanggalPermintaan)} ({previewItem.jamPermintaan})
                </p>
              </div>
              <dl className="grid grid-cols-2 gap-y-2 text-xs">
                <dt className="text-slate-500">Tujuan PMI / Supplier</dt>
                <dd className="font-medium text-slate-900">{previewItem.tujuanPmi}</dd>
                <dt className="text-slate-500">Jenis Reagensia</dt>
                <dd className="font-medium text-slate-900">
                  {KIND_LABELS[previewItem.jenisReagensia]}
                </dd>
                <dt className="text-slate-500">Jumlah Sel Panel</dt>
                <dd className="font-mono text-slate-900">
                  {previewItem.jumlahSelPanel} {previewItem.satuan}
                </dd>
                <dt className="text-slate-500">Jumlah T-Cell ABO</dt>
                <dd className="font-mono text-slate-900">
                  {previewItem.jumlahTsellAbo} {previewItem.satuan}
                </dd>
                <dt className="text-slate-500">Sifat</dt>
                <dd className="uppercase font-semibold text-slate-900">{previewItem.sifat}</dd>
                <dt className="text-slate-500">Status</dt>
                <dd className="font-semibold text-slate-900">
                  {STATUS_LABELS[previewItem.status]}
                </dd>
                <dt className="text-slate-500">Peminta</dt>
                <dd className="text-slate-900">{previewItem.peminta}</dd>
                {previewItem.lotReagensia && (
                  <>
                    <dt className="text-slate-500">Nomor Lot</dt>
                    <dd className="font-mono text-slate-900">{previewItem.lotReagensia}</dd>
                  </>
                )}
              </dl>
              {previewItem.catatan && (
                <p className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                  Catatan: {previewItem.catatan}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 space-y-4">
            <h4 className="text-sm font-semibold text-slate-900">Hapus Permintaan Reagensia?</h4>
            <p className="text-xs text-slate-600">
              Permintaan <strong>{deleteTarget.nomorPermintaan}</strong> akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3 py-1.5 text-xs text-white bg-red-700 rounded-lg cursor-pointer"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
