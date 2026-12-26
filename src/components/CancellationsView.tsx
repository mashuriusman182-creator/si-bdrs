import { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import { Download, Eye, Pencil, RotateCcw, Search, X } from 'lucide-react';
import type {
  BloodBag,
  BloodCancellation,
  BloodIssue,
  BloodRequest,
  CrossmatchRecord,
} from '../types/bloodBank';
import { CANCEL_REASONS } from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  clampStr,
  componentLabel,
  exportCsv,
  extractFriendlyError,
  formatShortDate,
  todayIsoDate,
} from '../lib/utils';
import { cancellationSourceLabel, cancelReturnStatusMeta } from '../lib/cancellations';
import { CancelBloodModal, type CancelBloodTarget } from './CancelBloodModal';
import { RequestSummaryPreviewModal } from './RequestSummaryPreviewModal';
import { DateInput } from './DateInput';

interface CancellationsViewProps {
  cancellations: BloodCancellation[];
  bags: BloodBag[];
  requests: BloodRequest[];
  crossmatches: CrossmatchRecord[];
  issues: BloodIssue[];
  uid: string;
  staffName: string;
  canEdit: boolean;
  onRefresh: () => Promise<void>;
}

export function CancellationsView({
  cancellations,
  bags,
  requests,
  crossmatches,
  issues,
  uid,
  staffName,
  canEdit,
  onRefresh,
}: CancellationsViewProps) {
  const [subTab, setSubTab] = useState<'riwayat' | 'belum_digunakan'>('riwayat');
  const [search, setSearch] = useState('');
  const [cancelTarget, setCancelTarget] = useState<CancelBloodTarget | null>(null);
  const [editingCancel, setEditingCancel] = useState<BloodCancellation | null>(null);
  const [editNomorFormulir, setEditNomorFormulir] = useState('');
  const [editTanggalLahir, setEditTanggalLahir] = useState('');
  const [editRuangan, setEditRuangan] = useState('');
  const [editTanggalBatal, setEditTanggalBatal] = useState('');
  const [editJamBatal, setEditJamBatal] = useState('');
  const [editDibatalkanOleh, setEditDibatalkanOleh] = useState('');
  const [editAlasan, setEditAlasan] = useState('');
  const [editCatatan, setEditCatatan] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [previewReqNo, setPreviewReqNo] = useState<{
    request: BloodRequest | null;
    nomorPermintaanFallback: string;
  } | null>(null);

  const openEditCancel = (item: BloodCancellation) => {
    setEditingCancel(item);
    setEditNomorFormulir(item.nomorFormulir || '');
    setEditTanggalLahir(item.tanggalLahirPasien || '');
    setEditRuangan(item.ruangan || '');
    setEditTanggalBatal(item.tanggalBatal || todayIsoDate());
    setEditJamBatal(item.jamBatal || '');
    setEditDibatalkanOleh(item.dibatalkanOleh || '');
    setEditAlasan(item.alasanBatal || '');
    setEditCatatan(item.catatan || '');
    setEditError(null);
  };

  const handleSaveEditCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCancel) return;
    setEditError(null);
    if (!editDibatalkanOleh.trim() || !editAlasan.trim()) {
      setEditError('Nama yang membatalkan dan alasan pembatalan wajib diisi.');
      return;
    }
    setEditSaving(true);
    try {
      await updateDoc(doc(db, 'blood_cancellations', editingCancel.id), {
        tanggalLahirPasien: clampStr(editTanggalLahir, 32),
        nomorFormulir: clampStr(editNomorFormulir, 64),
        ruangan: clampStr(editRuangan, 80),
        tanggalBatal: clampStr(editTanggalBatal, 32),
        jamBatal: clampStr(editJamBatal, 16),
        dibatalkanOleh: clampStr(editDibatalkanOleh, 100),
        alasanBatal: clampStr(editAlasan, 260),
        catatan: clampStr(editCatatan, 400),
        updatedAt: serverTimestamp(),
      });
      setEditingCancel(null);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `blood_cancellations/${editingCancel.id}`);
      } catch (wrapped) {
        setEditError(extractFriendlyError(wrapped));
      }
    } finally {
      setEditSaving(false);
    }
  };

  const reqMap = useMemo(() => new Map(requests.map((r) => [r.id, r])), [requests]);
  const xmByBagId = useMemo(() => {
    const map = new Map<string, CrossmatchRecord>();
    for (const xm of crossmatches) {
      if (!map.has(xm.bagId) || xm.hasil === 'cocok') {
        map.set(xm.bagId, xm);
      }
    }
    return map;
  }, [crossmatches]);
  const issueByBagId = useMemo(() => {
    const map = new Map<string, BloodIssue>();
    for (const iss of issues) {
      map.set(iss.bagId, iss);
    }
    return map;
  }, [issues]);

  // All unused bags eligible for cancellation (reserved from crossmatch OR issued/keluar not yet used)
  const unusedActiveBags = useMemo(() => {
    return bags
      .filter((b) => b.status === 'reserved' || b.status === 'keluar')
      .map((bag) => {
        const xm = xmByBagId.get(bag.id) || null;
        const issue = issueByBagId.get(bag.id) || null;
        const req =
          (bag.reservedRequestId ? reqMap.get(bag.reservedRequestId) : undefined) ||
          (xm ? reqMap.get(xm.requestId) : undefined) ||
          (issue ? reqMap.get(issue.requestId) : undefined) ||
          null;
        return { bag, xm, issue, req };
      })
      .sort((a, b) => {
        // Put issued first or reserved first? Sort by date desc, then reserved first
        if (a.bag.status !== b.bag.status) return a.bag.status === 'reserved' ? -1 : 1;
        return (a.xm?.tanggalUji || '').localeCompare(b.xm?.tanggalUji || '') * -1;
      });
  }, [bags, xmByBagId, issueByBagId, reqMap]);

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cancellations;
    return cancellations.filter(
      (c) =>
        c.nomorPembatalan.toLowerCase().includes(q) ||
        c.nomorPermintaan.toLowerCase().includes(q) ||
        (c.nomorFormulir || '').toLowerCase().includes(q) ||
        c.nomorKantong.toLowerCase().includes(q) ||
        c.namaPasien.toLowerCase().includes(q) ||
        c.noRm.toLowerCase().includes(q) ||
        c.dibatalkanOleh.toLowerCase().includes(q) ||
        c.alasanBatal.toLowerCase().includes(q)
    );
  }, [cancellations, search]);

  const filteredUnused = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return unusedActiveBags;
    return unusedActiveBags.filter(
      ({ bag, xm, issue, req }) =>
        bag.nomorKantong.toLowerCase().includes(q) ||
        (req?.nomorPermintaan || xm?.nomorPermintaan || issue?.nomorPermintaan || '')
          .toLowerCase()
          .includes(q) ||
        (req?.namaPasien || xm?.namaPasien || issue?.namaPasien || bag.reservedPasien || '')
          .toLowerCase()
          .includes(q) ||
        (req?.noRm || xm?.noRm || issue?.noRm || '').toLowerCase().includes(q)
    );
  }, [unusedActiveBags, search]);

  const historyPagination = useTablePagination(filteredHistory, 10);
  const unusedPagination = useTablePagination(filteredUnused, 10);

  const handleExport = () => {
    exportCsv(
      `pembatalan-darah-${todayIsoDate()}.csv`,
      [
        'No. Pembatalan',
        'Sumber',
        'Tanggal Batal',
        'Jam Batal',
        'Yang Membatalkan',
        'Alasan Pembatalan',
        'No. Permintaan',
        'No. Formulir',
        'No. Kantong',
        'Komponen',
        'Gol/Rh',
        'Pasien',
        'No. RM',
        'Tgl Lahir Pasien',
        'Ruangan',
        'Status Kembali',
        'Petugas Input',
        'Catatan',
      ],
      filteredHistory.map((c) => [
        c.nomorPembatalan,
        cancellationSourceLabel(c.sumberBatal),
        formatShortDate(c.tanggalBatal),
        c.jamBatal,
        c.dibatalkanOleh,
        c.alasanBatal,
        c.nomorPermintaan,
        c.nomorFormulir || '',
        c.nomorKantong,
        c.komponen,
        c.golonganDarah ? `${c.golonganDarah}${c.rhesus === 'BELUM' ? '' : c.rhesus}` : '',
        c.namaPasien,
        c.noRm,
        c.tanggalLahirPasien ? formatShortDate(c.tanggalLahirPasien) : '',
        c.ruangan,
        cancelReturnStatusMeta(c.statusKembali).label,
        c.petugasInput,
        c.catatan,
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setSubTab('riwayat')}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'riwayat'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              Riwayat Pembatalan ({cancellations.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('belum_digunakan')}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'belum_digunakan'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              Darah Belum Digunakan ({unusedActiveBags.length})
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor CSV
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => setSubTab('belum_digunakan')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Pembatalan Darah Belum Digunakan
              </button>
            )}
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              subTab === 'riwayat'
                ? 'Cari nomor batal, nomor permintaan, kantong, pasien, pembatal, atau alasan...'
                : 'Cari nomor kantong, nomor permintaan, nama pasien, atau No. RM...'
            }
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
          />
        </div>
      </div>

      {/* Tab 1: Cancellation History */}
      {subTab === 'riwayat' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredHistory.length === 0 ? (
            <div className="py-14 px-6 text-center text-sm text-slate-500">
              Belum ada catatan pembatalan darah. Klik tombol{' '}
              <strong>Pembatalan Darah Belum Digunakan</strong> untuk membatalkan dan mengembalikan
              kantong darah ke stok.
            </div>
          ) : (
            <>
              <TableRowLimitBar
                limit={historyPagination.limit}
                onLimitChange={historyPagination.setLimit}
                totalItems={historyPagination.totalItems}
                startIndex={historyPagination.startIndex}
                endIndex={historyPagination.endIndex}
                page={historyPagination.page}
                totalPages={historyPagination.totalPages}
                onPageChange={historyPagination.setPage}
                label="pembatalan"
              />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 text-left font-medium">No. Batal / Tgl &amp; Jam</th>
                    <th className="py-3 px-3 text-left font-medium">No. Permintaan / Pasien</th>
                    <th className="py-3 px-3 text-left font-medium">Kantong Darah</th>
                    <th className="py-3 px-3 text-left font-medium">Yang Membatalkan</th>
                    <th className="py-3 px-3 text-left font-medium">Alasan Pembatalan</th>
                    <th className="py-3 px-3 text-left font-medium">Status Stok</th>
                    <th className="py-3 px-4 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyPagination.visibleItems.map((item) => {
                    const st = cancelReturnStatusMeta(item.statusKembali);
                    const linkedReq =
                      (item.requestId ? reqMap.get(item.requestId) : undefined) ||
                      requests.find((r) => r.nomorPermintaan === item.nomorPermintaan) ||
                      null;

                    return (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono font-medium text-slate-900">
                            {item.nomorPembatalan}
                          </div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            {formatShortDate(item.tanggalBatal)} · {item.jamBatal || '-'}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-mono text-xs text-slate-900 whitespace-nowrap">
                            {item.nomorPermintaan || '-'}
                            {item.nomorFormulir && (
                              <span className="text-slate-500"> · Form {item.nomorFormulir}</span>
                            )}
                          </div>
                          <div className="font-medium text-slate-900 whitespace-nowrap">
                            {item.namaPasien || '-'}
                          </div>
                          <div className="text-xs text-slate-500 whitespace-nowrap">
                            <span className="font-mono">{item.noRm || '-'}</span>
                            {item.tanggalLahirPasien && (
                              <span className="font-mono">
                                {' '}· Lahir {formatShortDate(item.tanggalLahirPasien)}
                              </span>
                            )}
                            {item.ruangan ? ` · ${item.ruangan}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {item.nomorKantong ? (
                            <>
                              <div className="font-mono text-slate-900">{item.nomorKantong}</div>
                              <div className="text-xs text-slate-500">
                                {item.komponen ? componentLabel(item.komponen) : '-'} ·{' '}
                                <span className="inline-block px-1.5 py-0.5 rounded bg-yellow-300 font-bold text-red-600">
                                  {item.golonganDarah}
                                  {item.rhesus === 'BELUM' ? '' : item.rhesus}
                                </span>
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">
                              {cancellationSourceLabel(item.sumberBatal)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-900 whitespace-nowrap">
                          <div className="font-medium">{item.dibatalkanOleh}</div>
                          <div className="text-slate-500">Input: {item.petugasInput}</div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 max-w-xs">
                          <div className="font-medium text-slate-900">{item.alasanBatal}</div>
                          {item.catatan && (
                            <div className="text-slate-500 mt-0.5">{item.catatan}</div>
                          )}
                        </td>
                        <td className={`py-3 px-3 text-xs whitespace-nowrap ${st.colorClass}`}>
                          {st.label}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewReqNo({
                                  request: linkedReq,
                                  nomorPermintaanFallback: item.nomorPermintaan,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              Preview
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditCancel(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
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
      )}

      {/* Tab 2: Unused Blood Bags (Reserved or Issued) ready to cancel */}
      {subTab === 'belum_digunakan' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredUnused.length === 0 ? (
            <div className="py-14 px-6 text-center text-sm text-slate-500">
              Tidak ada kantong darah terpesan atau terkeluarkan yang tersedia untuk dibatalkan.
            </div>
          ) : (
            <>
              <TableRowLimitBar
                limit={unusedPagination.limit}
                onLimitChange={unusedPagination.setLimit}
                totalItems={unusedPagination.totalItems}
                startIndex={unusedPagination.startIndex}
                endIndex={unusedPagination.endIndex}
                page={unusedPagination.page}
                totalPages={unusedPagination.totalPages}
                onPageChange={unusedPagination.setPage}
                label="kantong"
              />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 text-left font-medium">No. Kantong</th>
                    <th className="py-3 px-3 text-left font-medium">Status Saat Ini</th>
                    <th className="py-3 px-3 text-left font-medium">No. Permintaan / Pasien</th>
                    <th className="py-3 px-3 text-left font-medium">Ruangan</th>
                    <th className="py-3 px-3 text-left font-medium">Tgl Cross / Tgl Keluar</th>
                    <th className="py-3 px-4 text-right font-medium">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {unusedPagination.visibleItems.map(({ bag, xm, issue, req }) => {
                    const reqNo =
                      req?.nomorPermintaan || xm?.nomorPermintaan || issue?.nomorPermintaan || '-';
                    const patientName =
                      req?.namaPasien || xm?.namaPasien || issue?.namaPasien || bag.reservedPasien || '-';
                    const rm = req?.noRm || xm?.noRm || issue?.noRm || '-';
                    const room = req?.ruangan || issue?.ruanganTujuan || '-';
                    return (
                      <tr key={bag.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono font-medium text-slate-900">
                            {bag.nomorKantong}
                          </div>
                          <div className="text-xs text-slate-500">
                            {componentLabel(bag.komponen)} ·{' '}
                            <span className="inline-block px-1.5 py-0.5 rounded bg-yellow-300 font-bold text-red-600">
                              {bag.golonganDarah}
                              {bag.rhesus}
                            </span>{' '}
                            · Exp {formatShortDate(bag.tanggalExpired)}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs whitespace-nowrap">
                          {bag.status === 'keluar' ? (
                            <span className="font-semibold text-amber-700">
                              Sudah Keluar (Belum Digunakan)
                            </span>
                          ) : (
                            <span className="font-semibold text-sky-700">
                              Terpesan (Hasil Crossmatch)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-mono text-xs text-slate-900 whitespace-nowrap">
                            {reqNo}
                          </div>
                          <div className="font-medium text-slate-900 whitespace-nowrap">
                            {patientName}
                          </div>
                          <div className="text-xs text-slate-500 font-mono">{rm}</div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                          {room}
                        </td>
                        <td className="py-3 px-3 text-xs font-mono text-slate-600 whitespace-nowrap">
                          <div>Cross: {xm ? formatShortDate(xm.tanggalUji) : '-'}</div>
                          <div>Keluar: {issue ? formatShortDate(issue.tanggalKeluar) : '-'}</div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewReqNo({
                                  request: req,
                                  nomorPermintaanFallback: reqNo === '-' ? '' : reqNo,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              Preview
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() =>
                                  setCancelTarget({
                                    sumberBatal:
                                      bag.status === 'keluar' ? 'pengeluaran' : 'crossmatch',
                                    bag,
                                    crossmatch: xm,
                                    issue,
                                    request: req,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Batalkan Darah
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
      )}

      {cancelTarget && (
        <CancelBloodModal
          target={cancelTarget}
          allCrossmatches={crossmatches}
          allBags={bags}
          allIssues={issues}
          staffName={staffName}
          uid={uid}
          onClose={() => setCancelTarget(null)}
          onSuccess={onRefresh}
        />
      )}

      {previewReqNo && (
        <RequestSummaryPreviewModal
          title="Preview Pembatalan & Rekap Permintaan"
          request={previewReqNo.request}
          nomorPermintaanFallback={previewReqNo.nomorPermintaanFallback}
          crossmatches={crossmatches}
          issues={issues}
          cancellations={cancellations}
          bags={bags}
          canEdit={canEdit}
          onClose={() => setPreviewReqNo(null)}
          onCancelBag={(params) => {
            setPreviewReqNo(null);
            setCancelTarget({
              sumberBatal: params.bag?.status === 'keluar' ? 'pengeluaran' : 'crossmatch',
              ...params,
            });
          }}
        />
      )}
      {editingCancel && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/50">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-red-700" />
                <h3 className="text-base font-semibold text-slate-900">
                  Edit Data Pembatalan ({editingCancel.nomorPembatalan})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingCancel(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditCancel} className="overflow-y-auto p-6 space-y-4">
              {editError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {editError}
                </div>
              )}

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
                <div>
                  Pasien: <strong className="text-slate-900">{editingCancel.namaPasien || '-'}</strong>{' '}
                  (<span className="font-mono">{editingCancel.noRm || '-'}</span>)
                </div>
                {editingCancel.nomorKantong && (
                  <div>
                    Kantong:{' '}
                    <strong className="font-mono text-slate-900">
                      {editingCancel.nomorKantong}
                    </strong>{' '}
                    · {editingCancel.komponen ? componentLabel(editingCancel.komponen) : '-'}{' '}
                    {editingCancel.golonganDarah}
                    {editingCancel.rhesus === 'BELUM' ? '' : editingCancel.rhesus}
                  </div>
                )}
                <div>
                  Status Pengembalian Stok:{' '}
                  <strong className={cancelReturnStatusMeta(editingCancel.statusKembali).colorClass}>
                    {cancelReturnStatusMeta(editingCancel.statusKembali).label}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    No. Permintaan
                  </label>
                  <input
                    readOnly
                    value={editingCancel.nomorPermintaan || '-'}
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
                    value={editNomorFormulir}
                    onChange={(e) => setEditNomorFormulir(e.target.value)}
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
                    value={editTanggalLahir}
                    onChange={setEditTanggalLahir}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ruangan</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={editRuangan}
                    onChange={(e) => setEditRuangan(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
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
                    value={editTanggalBatal}
                    onChange={setEditTanggalBatal}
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
                    value={editJamBatal}
                    onChange={(e) => setEditJamBatal(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Yang Membatalkan *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={editDibatalkanOleh}
                  onChange={(e) => setEditDibatalkanOleh(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Alasan Pembatalan *
                </label>
                <input
                  type="text"
                  list="cancel-reasons-edit-list"
                  required
                  maxLength={260}
                  value={editAlasan}
                  onChange={(e) => setEditAlasan(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <datalist id="cancel-reasons-edit-list">
                  {CANCEL_REASONS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan Tambahan
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={editCatatan}
                  onChange={(e) => setEditCatatan(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingCancel(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
