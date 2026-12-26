import { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import { AlertTriangle, Download, Eye, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import type {
  BloodBag,
  BloodCancellation,
  BloodIssue,
  BloodRequest,
  CrossmatchRecord,
} from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  clampStr,
  componentLabel,
  daysUntil,
  exportCsv,
  extractFriendlyError,
  formatShortDate,
  generateDocId,
  generateRefNumber,
  nowTimeHHMM,
  todayIsoDate,
} from '../lib/utils';
import { RequestSummaryPreviewModal } from './RequestSummaryPreviewModal';
import { DateInput } from './DateInput';
import { CancelBloodModal, type CancelBloodTarget } from './CancelBloodModal';

interface BloodIssueViewProps {
  issues: BloodIssue[];
  crossmatches: CrossmatchRecord[];
  bags: BloodBag[];
  requests: BloodRequest[];
  cancellations: BloodCancellation[];
  uid: string;
  staffName: string;
  canEdit: boolean;
  preselectedCrossmatchId: string | null;
  onClearPreselect: () => void;
  onRefresh: () => Promise<void>;
}

export function BloodIssueView({
  issues,
  crossmatches,
  bags,
  requests,
  cancellations,
  uid,
  staffName,
  canEdit,
  preselectedCrossmatchId,
  onClearPreselect,
  onRefresh,
}: BloodIssueViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingIssue, setEditingIssue] = useState<BloodIssue | null>(null);
  const [previewIssue, setPreviewIssue] = useState<BloodIssue | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CancelBloodTarget | null>(null);
  const [crossmatchId, setCrossmatchId] = useState('');
  const [tanggalLahirPasien, setTanggalLahirPasien] = useState('');
  const [nomorFormulir, setNomorFormulir] = useState('');
  const [ruanganTujuan, setRuanganTujuan] = useState('');
  const [tanggalKeluar, setTanggalKeluar] = useState(todayIsoDate());
  const [jamKeluar, setJamKeluar] = useState(nowTimeHHMM());
  const [pengambil, setPengambil] = useState('');
  const [suhuTransport, setSuhuTransport] = useState('4.2');
  const [kondisiVisual, setKondisiVisual] = useState<'baik' | 'tidak_layak'>('baik');
  const [petugasPengeluaran, setPetugasPengeluaran] = useState(staffName);
  const [catatan, setCatatan] = useState('');
  const [expiredConfirmed, setExpiredConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const bagMap = useMemo(() => new Map(bags.map((b) => [b.id, b])), [bags]);
  const reqMap = useMemo(() => new Map(requests.map((r) => [r.id, r])), [requests]);
  const xmMap = useMemo(() => new Map(crossmatches.map((c) => [c.id, c])), [crossmatches]);

  const readyCrossmatches = useMemo(
    () =>
      crossmatches.filter((xm) => {
        const bag = bagMap.get(xm.bagId);
        return xm.hasil === 'cocok' && bag?.status === 'reserved';
      }),
    [crossmatches, bagMap]
  );

  const readyExpiredCount = useMemo(
    () =>
      readyCrossmatches.filter((xm) => {
        const bag = bagMap.get(xm.bagId);
        return bag ? daysUntil(bag.tanggalExpired) < 0 : false;
      }).length,
    [readyCrossmatches, bagMap]
  );

  const issuePagination = useTablePagination(issues, 10);

  const selectedXm = useMemo(
    () => readyCrossmatches.find((c) => c.id === crossmatchId) || null,
    [readyCrossmatches, crossmatchId]
  );

  const selectedBag = useMemo(
    () => (selectedXm ? bagMap.get(selectedXm.bagId) || null : null),
    [selectedXm, bagMap]
  );

  const selectedBagDaysLeft = selectedBag ? daysUntil(selectedBag.tanggalExpired) : null;
  const selectedBagExpired = selectedBagDaysLeft !== null && selectedBagDaysLeft < 0;
  const selectedBagNearExpiry =
    selectedBagDaysLeft !== null && selectedBagDaysLeft >= 0 && selectedBagDaysLeft <= 3;

  useEffect(() => {
    setExpiredConfirmed(false);
  }, [crossmatchId]);

  useEffect(() => {
    if (preselectedCrossmatchId && canEdit) {
      const found = readyCrossmatches.find((c) => c.id === preselectedCrossmatchId);
      if (found) {
        const linkedReq = reqMap.get(found.requestId);
        setEditingIssue(null);
        setCrossmatchId(preselectedCrossmatchId);
        setTanggalLahirPasien(found.tanggalLahirPasien || linkedReq?.tanggalLahirPasien || '');
        setNomorFormulir(found.nomorFormulir || linkedReq?.nomorFormulir || '');
        setRuanganTujuan(linkedReq?.ruangan || '');
        setTanggalKeluar(todayIsoDate());
        setJamKeluar(nowTimeHHMM());
        setPengambil('');
        setSuhuTransport('4.2');
        setKondisiVisual('baik');
        setPetugasPengeluaran(staffName);
        setCatatan('');
        setExpiredConfirmed(false);
        setErrorMsg(null);
        setModalOpen(true);
      }
      onClearPreselect();
    }
  }, [preselectedCrossmatchId, readyCrossmatches, reqMap, canEdit, staffName, onClearPreselect]);

  const openModal = () => {
    const first = readyCrossmatches[0];
    const linkedReq = first ? reqMap.get(first.requestId) : undefined;
    setEditingIssue(null);
    setCrossmatchId(first?.id || '');
    setTanggalLahirPasien(first?.tanggalLahirPasien || linkedReq?.tanggalLahirPasien || '');
    setNomorFormulir(first?.nomorFormulir || linkedReq?.nomorFormulir || '');
    setRuanganTujuan(linkedReq?.ruangan || '');
    setTanggalKeluar(todayIsoDate());
    setJamKeluar(nowTimeHHMM());
    setPengambil('');
    setSuhuTransport('4.2');
    setKondisiVisual('baik');
    setPetugasPengeluaran(staffName);
    setCatatan('');
    setExpiredConfirmed(false);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (item: BloodIssue) => {
    const xm = xmMap.get(item.crossmatchId);
    const req = reqMap.get(item.requestId);
    setEditingIssue(item);
    setCrossmatchId(item.crossmatchId);
    setTanggalLahirPasien(
      item.tanggalLahirPasien || xm?.tanggalLahirPasien || req?.tanggalLahirPasien || ''
    );
    setNomorFormulir(item.nomorFormulir || xm?.nomorFormulir || req?.nomorFormulir || '');
    setRuanganTujuan(item.ruanganTujuan);
    setTanggalKeluar(item.tanggalKeluar);
    setJamKeluar(item.jamKeluar || '');
    setPengambil(item.pengambil);
    setSuhuTransport(String(item.suhuTransport));
    setKondisiVisual(item.kondisiVisual);
    setPetugasPengeluaran(item.petugasPengeluaran);
    setCatatan(item.catatan || '');
    setExpiredConfirmed(true);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const tempVal = Number(suhuTransport);
    if (Number.isNaN(tempVal) || tempVal < -40 || tempVal > 40) {
      setErrorMsg('Suhu transportasi harus valid (-40°C s/d 40°C).');
      return;
    }

    if (editingIssue) {
      if (!ruanganTujuan.trim()) {
        setErrorMsg('Ruangan tujuan wajib diisi.');
        return;
      }
      setSaving(true);
      setErrorMsg(null);
      try {
        await updateDoc(doc(db, 'blood_issues', editingIssue.id), {
          tanggalLahirPasien: clampStr(tanggalLahirPasien, 32),
          nomorFormulir: clampStr(nomorFormulir, 64),
          ruanganTujuan: clampStr(ruanganTujuan, 80),
          pengambil: clampStr(pengambil, 100),
          suhuTransport: tempVal,
          kondisiVisual,
          petugasPengeluaran: clampStr(petugasPengeluaran || staffName, 100),
          tanggalKeluar: clampStr(tanggalKeluar || todayIsoDate(), 32),
          jamKeluar: clampStr(jamKeluar, 16),
          catatan: clampStr(catatan, 500),
          updatedAt: serverTimestamp(),
        });
        setModalOpen(false);
        setEditingIssue(null);
        await onRefresh();
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `blood_issues/${editingIssue.id}`);
        } catch (wrapped) {
          setErrorMsg(extractFriendlyError(wrapped));
        }
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!selectedXm) {
      setErrorMsg('Pilih hasil crossmatch yang sudah cocok dan terpesan.');
      return;
    }
    const bag = bagMap.get(selectedXm.bagId);
    const req = reqMap.get(selectedXm.requestId);
    if (!bag || !req) {
      setErrorMsg('Data kantong atau permintaan terkait tidak ditemukan.');
      return;
    }
    if (kondisiVisual === 'tidak_layak') {
      setErrorMsg('Kantong berstatus tidak layak visual tidak boleh dikeluarkan ke ruangan.');
      return;
    }
    if (selectedBagExpired && !expiredConfirmed) {
      setErrorMsg(
        `Kantong ${bag.nomorKantong} telah KEDALUWARSA sejak ${formatShortDate(bag.tanggalExpired)}. Centang konfirmasi verifikasi jika tetap wajib dikeluarkan.`
      );
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    const issueId = generateDocId('iss');
    const expPrefix = selectedBagExpired
      ? `[PERINGATAN: Kantong EXPIRED (${formatShortDate(bag.tanggalExpired)})] `
      : '';
    try {
      const batch = writeBatch(db);
      const nextFulfilled = Math.min(req.jumlahDiminta, req.jumlahTerpenuhi + 1);
      const nextReqStatus = nextFulfilled >= req.jumlahDiminta ? 'terdistribusi' : 'siap_diambil';

      batch.set(doc(db, 'blood_issues', issueId), {
        nomorPengeluaran: generateRefNumber('OUT'),
        requestId: req.id,
        nomorPermintaan: clampStr(req.nomorPermintaan, 64),
        crossmatchId: selectedXm.id,
        bagId: bag.id,
        nomorKantong: clampStr(bag.nomorKantong, 64),
        komponen: bag.komponen,
        golonganDarah: bag.golonganDarah,
        rhesus: bag.rhesus,
        namaPasien: clampStr(req.namaPasien, 120),
        noRm: clampStr(req.noRm, 40),
        tanggalLahirPasien: clampStr(tanggalLahirPasien, 32),
        nomorFormulir: clampStr(nomorFormulir, 64),
        ruanganTujuan: clampStr(req.ruangan, 80),
        pengambil: clampStr(pengambil, 100),
        suhuTransport: tempVal,
        kondisiVisual,
        petugasPengeluaran: clampStr(petugasPengeluaran || staffName, 100),
        tanggalKeluar: clampStr(tanggalKeluar || todayIsoDate(), 32),
        jamKeluar: clampStr(jamKeluar, 16),
        catatan: clampStr(`${expPrefix}${catatan}`, 500),
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Atomic bag status transition to 'keluar' (verified by existsAfter in rules)
      batch.update(doc(db, 'blood_bags', bag.id), {
        status: 'keluar',
        issuedIssueId: issueId,
        catatan: clampStr(`Dikeluarkan ke ${req.ruangan} untuk ${req.namaPasien}`, 500),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'blood_requests', req.id), {
        jumlahTerpenuhi: nextFulfilled,
        status: nextReqStatus,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'blood_issues');
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    exportCsv(
      `pengeluaran-darah-${todayIsoDate()}.csv`,
      [
        'No. Pengeluaran',
        'Tanggal Keluar',
        'Tanggal Cross',
        'Jam Permintaan',
        'Jam Cross',
        'Selesai Cross',
        'Jam Diserahkan',
        'No. Permintaan',
        'No. Formulir',
        'No. Kantong',
        'Tgl Kedaluwarsa',
        'Komponen',
        'Gol/Rh',
        'Pasien',
        'No. RM',
        'Tgl Lahir Pasien',
        'Ruangan Tujuan',
        'Pengambil',
        'Suhu (°C)',
        'Petugas UTDRS',
      ],
      issues.map((i) => {
        const req = reqMap.get(i.requestId);
        const xm = xmMap.get(i.crossmatchId);
        const bag = bagMap.get(i.bagId);
        const dob = i.tanggalLahirPasien || xm?.tanggalLahirPasien || req?.tanggalLahirPasien || '';
        return [
          i.nomorPengeluaran,
          formatShortDate(i.tanggalKeluar),
          xm?.tanggalUji ? formatShortDate(xm.tanggalUji) : '',
          req?.jamPermintaan || '',
          xm?.jamMulaiCross || '',
          xm?.jamSelesaiCross || '',
          i.jamKeluar || '',
          i.nomorPermintaan,
          i.nomorFormulir || xm?.nomorFormulir || req?.nomorFormulir || '',
          i.nomorKantong,
          bag?.tanggalExpired ? formatShortDate(bag.tanggalExpired) : '',
          i.komponen,
          `${i.golonganDarah}${i.rhesus}`,
          i.namaPasien,
          i.noRm,
          dob ? formatShortDate(dob) : '',
          i.ruanganTujuan,
          i.pengambil,
          i.suhuTransport,
          i.petugasPengeluaran,
        ];
      })
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Distribusi kantong darah terpesan yang lolos crossmatch ke ruangan tujuan. Sistem memberi
          peringatan keras bila kantong telah melewati tanggal kedaluwarsa.
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Ekspor CSV
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={openModal}
              disabled={readyCrossmatches.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Keluarkan Darah ({readyCrossmatches.length})
            </button>
          )}
        </div>
      </div>

      {/* Ready queue banner */}
      {readyCrossmatches.length > 0 && (
        <div
          className={`border rounded-xl px-5 py-3.5 text-sm flex flex-wrap items-center justify-between gap-3 ${
            readyExpiredCount > 0
              ? 'bg-red-50 border-red-200 text-red-950'
              : 'bg-emerald-50 border-emerald-200 text-emerald-950'
          }`}
        >
          <span className="flex items-center gap-2">
            {readyExpiredCount > 0 && (
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
            )}
            <span>
              Ada{' '}
              <strong className="font-mono tabular-nums">{readyCrossmatches.length}</strong> kantong
              darah lolos crossmatch yang siap diserahkan ke ruangan
              {readyExpiredCount > 0 && (
                <>
                  {' '}
                  — <strong>{readyExpiredCount} di antaranya sudah kedaluwarsa (EXPIRED)!</strong>
                </>
              )}
              .
            </span>
          </span>
          {canEdit && (
            <button
              type="button"
              onClick={openModal}
              className={`text-xs font-semibold hover:underline whitespace-nowrap cursor-pointer ${
                readyExpiredCount > 0 ? 'text-red-800' : 'text-emerald-900'
              }`}
            >
              Proses Pengeluaran
            </button>
          )}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {issues.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-slate-500">
            Belum ada catatan pengeluaran darah ke ruangan.
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={issuePagination.limit}
              onLimitChange={issuePagination.setLimit}
              totalItems={issuePagination.totalItems}
              startIndex={issuePagination.startIndex}
              endIndex={issuePagination.endIndex}
              page={issuePagination.page}
              totalPages={issuePagination.totalPages}
              onPageChange={issuePagination.setPage}
              label="pengeluaran"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium whitespace-nowrap">
                    No. Keluar / Permintaan
                  </th>
                  <th className="py-3 px-3 text-left font-medium">No. Kantong</th>
                  <th className="py-3 px-3 text-left font-medium">Pasien / Ruangan</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">Tgl Cross</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">Jam Minta</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">Jam Cross</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">
                    Selesai Cross
                  </th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">
                    Diserahkan
                  </th>
                  <th className="py-3 px-3 text-right font-medium">Suhu</th>
                  <th className="py-3 px-3 text-left font-medium">Pengambil</th>
                  <th className="py-3 px-4 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {issuePagination.visibleItems.map((item) => {
                  const req = reqMap.get(item.requestId);
                  const xm = xmMap.get(item.crossmatchId);
                  const bag = bagMap.get(item.bagId);
                  const wasExpired = bag && bag.tanggalExpired < item.tanggalKeluar;
                  const canCancelUnused = canEdit && bag?.status === 'keluar';

                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-medium text-slate-900">
                          {item.nomorPengeluaran}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-600">
                          <span>{item.nomorPermintaan}</span>
                          {(item.nomorFormulir || xm?.nomorFormulir || req?.nomorFormulir) && (
                            <span>
                              · Form: {item.nomorFormulir || xm?.nomorFormulir || req?.nomorFormulir}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {formatShortDate(item.tanggalKeluar)}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono text-slate-900">{item.nomorKantong}</div>
                        <div className="text-xs text-slate-500">
                          {componentLabel(item.komponen)} ·{' '}
                          <span className="inline-block px-1.5 py-0.5 rounded bg-yellow-300 font-bold text-red-600">
                            {item.golonganDarah}
                            {item.rhesus}
                          </span>
                        </div>
                        {wasExpired && (
                          <div className="text-[11px] text-red-700 font-semibold flex items-center gap-1 mt-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Expired ({formatShortDate(bag.tanggalExpired)})</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900 whitespace-nowrap">
                          {item.namaPasien}
                        </div>
                        <div className="text-xs text-slate-500 whitespace-nowrap">
                          <span className="font-mono">{item.noRm}</span>
                          {(item.tanggalLahirPasien || xm?.tanggalLahirPasien || req?.tanggalLahirPasien) && (
                            <span className="font-mono">
                              {' '}· Lahir{' '}
                              {formatShortDate(
                                item.tanggalLahirPasien ||
                                  xm?.tanggalLahirPasien ||
                                  req?.tanggalLahirPasien ||
                                  ''
                              )}
                            </span>
                          )}{' '}
                          · {item.ruanganTujuan}
                        </div>
                      </td>
                      <td className="py-3 px-2 text-center font-mono text-xs text-slate-700 whitespace-nowrap">
                        {xm ? formatShortDate(xm.tanggalUji) : '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {req?.jamPermintaan || '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {xm?.jamMulaiCross || '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {xm?.jamSelesaiCross || '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs font-semibold text-emerald-700 whitespace-nowrap">
                        {item.jamKeluar || '-'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {item.suhuTransport.toFixed(1)} °C
                      </td>
                      <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                        <div>{item.pengambil}</div>
                        <div className="text-[11px] text-slate-500">{item.petugasPengeluaran}</div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewIssue(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            Preview
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          {canCancelUnused && (
                            <button
                              type="button"
                              onClick={() =>
                                setCancelTarget({
                                  sumberBatal: 'pengeluaran',
                                  issue: item,
                                  crossmatch: xm || null,
                                  bag: bag || null,
                                  request: req || null,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Batal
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

      {/* Modal: Unified Preview for ONE Request Number */}
      {previewIssue && (
        <RequestSummaryPreviewModal
          title="Preview Pengeluaran Darah (Semua Kantong)"
          request={reqMap.get(previewIssue.requestId) || null}
          nomorPermintaanFallback={previewIssue.nomorPermintaan}
          crossmatches={crossmatches}
          issues={issues}
          cancellations={cancellations}
          bags={bags}
          canEdit={canEdit}
          onClose={() => setPreviewIssue(null)}
          onCancelBag={(params) => {
            setPreviewIssue(null);
            setCancelTarget({
              sumberBatal: params.bag?.status === 'keluar' ? 'pengeluaran' : 'crossmatch',
              ...params,
            });
          }}
        />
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

      {/* Modal: Issue Blood Bag */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-base font-semibold text-slate-900">
                {editingIssue
                  ? `Edit Pengeluaran Darah (${editingIssue.nomorPengeluaran})`
                  : 'Form Pengeluaran Darah ke Ruangan'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingIssue(null);
                }}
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

              {editingIssue ? (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
                  <div>
                    Kantong:{' '}
                    <strong className="font-mono text-slate-900">
                      {editingIssue.nomorKantong}
                    </strong>{' '}
                    · {componentLabel(editingIssue.komponen)} {editingIssue.golonganDarah}
                    {editingIssue.rhesus}
                  </div>
                  <div>
                    Pasien: <strong className="text-slate-900">{editingIssue.namaPasien}</strong> (
                    <span className="font-mono">{editingIssue.noRm}</span>)
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Pilih Kantong Lolos Crossmatch *
                    </label>
                    <select
                      required
                      value={crossmatchId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setCrossmatchId(id);
                        const xm = readyCrossmatches.find((c) => c.id === id);
                        const req = xm ? reqMap.get(xm.requestId) : undefined;
                        setTanggalLahirPasien(xm?.tanggalLahirPasien || req?.tanggalLahirPasien || '');
                        setNomorFormulir(xm?.nomorFormulir || req?.nomorFormulir || '');
                        setRuanganTujuan(req?.ruangan || '');
                      }}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {readyCrossmatches.map((xm) => {
                        const bag = bagMap.get(xm.bagId);
                        const dLeft = bag ? daysUntil(bag.tanggalExpired) : null;
                        const expTag =
                          dLeft !== null && dLeft < 0
                            ? ' [EXPIRED!]'
                            : dLeft !== null && dLeft <= 3
                              ? ` [Hampir Exp: ${dLeft} hr]`
                              : '';
                        return (
                          <option key={xm.id} value={xm.id}>
                            {xm.nomorKantong} ({componentLabel(xm.komponen)} {xm.golDonor}
                            {xm.rhDonor}) — {xm.namaPasien} [{xm.noRm}]{expTag}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {selectedXm && (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
                      <div>
                        Tujuan:{' '}
                        <strong className="text-slate-900">
                          {reqMap.get(selectedXm.requestId)?.ruangan || '-'}
                        </strong>
                      </div>
                      <div>
                        Hasil Crossmatch: <span className="text-emerald-700 font-semibold">Cocok</span>{' '}
                        (Mayor {selectedXm.mayor}, Minor {selectedXm.minor}) · Kedaluwarsa:{' '}
                        <strong
                          className={`font-mono ${
                            selectedBagExpired
                              ? 'text-red-700'
                              : selectedBagNearExpiry
                                ? 'text-amber-700'
                                : 'text-slate-900'
                          }`}
                        >
                          {selectedBag ? formatShortDate(selectedBag.tanggalExpired) : '-'}
                        </strong>
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    No. Permintaan
                  </label>
                  <input
                    readOnly
                    value={
                      editingIssue
                        ? editingIssue.nomorPermintaan
                        : selectedXm?.nomorPermintaan || '-'
                    }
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
                {editingIssue && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Ruangan Tujuan *
                    </label>
                    <input
                      required
                      maxLength={80}
                      value={ruanganTujuan}
                      onChange={(e) => setRuanganTujuan(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                )}
              </div>

              {/* Expired Blood Warning */}
              {!editingIssue && selectedBagExpired && selectedBag && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg border border-red-300 bg-red-50 text-xs text-red-900 space-y-2"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        PERINGATAN KRITIS: Kantong darah ini sudah KEDALUWARSA (EXPIRED)!
                      </p>
                      <p className="leading-relaxed">
                        Nomor kantong <strong className="font-mono">{selectedBag.nomorKantong}</strong>{' '}
                        telah melewati tanggal kedaluwarsa{' '}
                        <strong className="font-mono">
                          {formatShortDate(selectedBag.tanggalExpired)}
                        </strong>{' '}
                        (lewat <strong>{Math.abs(selectedBagDaysLeft || 0)} hari</strong>). Darah
                        kedaluwarsa tidak layak ditransfusikan dan berisiko tinggi bagi pasien.
                      </p>
                    </div>
                  </div>
                  <label className="flex items-start gap-2 pt-2 border-t border-red-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={expiredConfirmed}
                      onChange={(e) => setExpiredConfirmed(e.target.checked)}
                      className="mt-0.5 accent-red-700"
                    />
                    <span className="font-medium">
                      Saya mengetahui kantong darah ini sudah expired dan tetap memverifikasi
                      pengeluaran atas instruksi tertulis dokter penanggung jawab.
                    </span>
                  </label>
                </div>
              )}

              {/* Near-expiry Warning */}
              {!editingIssue && selectedBagNearExpiry && selectedBag && (
                <div
                  role="alert"
                  className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Perhatian: Kantong darah{' '}
                    <strong className="font-mono">{selectedBag.nomorKantong}</strong> mendekati
                    tanggal kedaluwarsa (
                    {selectedBagDaysLeft === 0
                      ? 'berakhir hari ini'
                      : `sisa ${selectedBagDaysLeft} hari`}
                    ). Segera transfusikan bila layak.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Pengeluaran *
                  </label>
                  <DateInput
                    required
                    value={tanggalKeluar}
                    onChange={setTanggalKeluar}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jam Diserahkan *
                  </label>
                  <input
                    type="time"
                    required
                    value={jamKeluar}
                    onChange={(e) => setJamKeluar(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Suhu Transport (°C) *
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={suhuTransport}
                    onChange={(e) => setSuhuTransport(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Pengambil / Perawat *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={pengambil}
                    onChange={(e) => setPengambil(e.target.value)}
                    placeholder="Nama perawat / kurir ruangan"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Petugas Pengeluaran *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={petugasPengeluaran}
                    onChange={(e) => setPetugasPengeluaran(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pemeriksaan Visual Kantong
                </label>
                <select
                  value={kondisiVisual}
                  onChange={(e) => setKondisiVisual(e.target.value as 'baik' | 'tidak_layak')}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="baik">Baik (Tidak hemolisis/beku/bocor)</option>
                  <option value="tidak_layak">Tidak Layak (Tahan Pengeluaran)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditingIssue(null);
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving
                    ? 'Memproses...'
                    : editingIssue
                      ? 'Simpan Perubahan'
                      : 'Konfirmasi Pengeluaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
