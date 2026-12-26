import { useMemo } from 'react';
import { AlertTriangle, ArrowRightFromLine, FlaskConical, Printer, RotateCcw, X } from 'lucide-react';
import type {
  BloodBag,
  BloodCancellation,
  BloodIssue,
  BloodRequest,
  CrossmatchRecord,
} from '../types/bloodBank';
import { BLOOD_REQUEST_TYPE_LABELS } from '../types/bloodBank';
import {
  bagStatusMeta,
  calcDurationLabel,
  componentLabel,
  crossmatchResultMeta,
  formatShortDate,
  requestStatusMeta,
  urgencyMeta,
} from '../lib/utils';
import { cancellationSourceLabel, cancelReturnStatusMeta } from '../lib/cancellations';

interface RequestSummaryPreviewModalProps {
  title?: string;
  request: BloodRequest | null;
  nomorPermintaanFallback?: string;
  crossmatches: CrossmatchRecord[];
  issues: BloodIssue[];
  cancellations: BloodCancellation[];
  bags: BloodBag[];
  canEdit?: boolean;
  onClose: () => void;
  onStartCrossmatch?: (requestId: string) => void;
  onProceedToIssue?: (crossmatchId: string) => void;
  onCancelBag?: (params: {
    crossmatch?: CrossmatchRecord;
    issue?: BloodIssue;
    bag?: BloodBag;
    request?: BloodRequest;
  }) => void;
}

interface UnifiedBagRow {
  key: string;
  nomorKantong: string;
  komponen: string;
  golDonor: string;
  golResultLabel: string;
  golResultClass: string;
  xm?: CrossmatchRecord;
  issue?: BloodIssue;
  bag?: BloodBag;
  cancellation?: BloodCancellation;
  statusLabel: string;
  statusClass: string;
}

export function RequestSummaryPreviewModal({
  title = 'Preview Ringkasan Satu Nomor Permintaan',
  request,
  nomorPermintaanFallback,
  crossmatches,
  issues,
  cancellations,
  bags,
  canEdit = false,
  onClose,
  onStartCrossmatch,
  onProceedToIssue,
  onCancelBag,
}: RequestSummaryPreviewModalProps) {
  const targetReqNo = request?.nomorPermintaan || nomorPermintaanFallback || '';

  const linkedCrosses = useMemo(() => {
    return crossmatches.filter(
      (x) => (request && x.requestId === request.id) || (targetReqNo && x.nomorPermintaan === targetReqNo)
    );
  }, [crossmatches, request, targetReqNo]);

  const linkedIssues = useMemo(() => {
    return issues.filter(
      (i) => (request && i.requestId === request.id) || (targetReqNo && i.nomorPermintaan === targetReqNo)
    );
  }, [issues, request, targetReqNo]);

  const linkedCancels = useMemo(() => {
    return cancellations.filter(
      (c) => (request && c.requestId === request.id) || (targetReqNo && c.nomorPermintaan === targetReqNo)
    );
  }, [cancellations, request, targetReqNo]);

  const bagMap = useMemo(() => new Map(bags.map((b) => [b.id, b])), [bags]);

  // Combine ALL blood bags ever touched under this request number (crossmatched, issued, cancelled)
  const unifiedRows = useMemo<UnifiedBagRow[]>(() => {
    const rows: UnifiedBagRow[] = [];
    const seenKeys = new Set<string>();

    const getGolComparison = (
      golDonor: string,
      rhDonor: string,
      golPasien: string,
      rhPasien: string
    ) => {
      if (!golPasien || golPasien === 'BELUM') {
        return { label: `${golDonor}${rhDonor}`, cls: 'text-slate-700' };
      }
      if (golDonor === golPasien && rhDonor === rhPasien) {
        return { label: `Identik (${golDonor}${rhDonor})`, cls: 'text-emerald-700 font-medium' };
      }
      return {
        label: `Beda (${golDonor}${rhDonor} → ${golPasien}${rhPasien})`,
        cls: 'text-amber-700 font-semibold',
      };
    };

    // 1. Start from all crossmatch records
    for (const xm of linkedCrosses) {
      const iss = linkedIssues.find((i) => i.crossmatchId === xm.id || i.bagId === xm.bagId);
      const cancel = linkedCancels.find(
        (c) => c.crossmatchId === xm.id || (c.bagId && c.bagId === xm.bagId && !iss)
      );
      const issueCancel = iss
        ? linkedCancels.find((c) => c.issueId === iss.id || c.bagId === iss.bagId)
        : undefined;
      const finalCancel = issueCancel || cancel;
      const bag = bagMap.get(xm.bagId);

      const golComp = getGolComparison(xm.golDonor, xm.rhDonor, xm.golPasien, xm.rhPasien);
      let statusLabel = crossmatchResultMeta(xm.hasil).label;
      let statusClass = crossmatchResultMeta(xm.hasil).colorClass;

      if (finalCancel && (xm.hasil === 'dibatalkan' || bag?.status !== 'keluar')) {
        statusLabel = `Dibatalkan (${cancelReturnStatusMeta(finalCancel.statusKembali).label})`;
        statusClass = 'text-red-700 font-medium';
      } else if (iss && bag?.status === 'keluar') {
        statusLabel = 'Terkeluarkan';
        statusClass = 'text-emerald-700 font-semibold';
      } else if (xm.hasil === 'cocok' && bag?.status === 'reserved') {
        statusLabel = 'Siap Diambil (Terpesan)';
        statusClass = 'text-sky-700 font-semibold';
      } else if (bag) {
        const meta = bagStatusMeta(bag.status);
        statusLabel = `${statusLabel} · Stok: ${meta.label}`;
      }

      seenKeys.add(`bag:${xm.bagId}:xm:${xm.id}`);
      rows.push({
        key: `xm-${xm.id}`,
        nomorKantong: xm.nomorKantong,
        komponen: componentLabel(xm.komponen),
        golDonor: `${xm.golDonor}${xm.rhDonor}`,
        golResultLabel: golComp.label,
        golResultClass: golComp.cls,
        xm,
        issue: iss,
        bag,
        cancellation: finalCancel,
        statusLabel,
        statusClass,
      });
    }

    // 2. Include any issued record not matched to a crossmatch above
    for (const iss of linkedIssues) {
      const alreadyIncluded = rows.some((r) => r.issue?.id === iss.id);
      if (alreadyIncluded) continue;
      const bag = bagMap.get(iss.bagId);
      const cancel = linkedCancels.find((c) => c.issueId === iss.id || c.bagId === iss.bagId);
      const golComp = getGolComparison(
        iss.golonganDarah,
        iss.rhesus,
        request?.golonganDarah || '',
        request?.rhesus || ''
      );
      rows.push({
        key: `iss-${iss.id}`,
        nomorKantong: iss.nomorKantong,
        komponen: componentLabel(iss.komponen),
        golDonor: `${iss.golonganDarah}${iss.rhesus}`,
        golResultLabel: golComp.label,
        golResultClass: golComp.cls,
        issue: iss,
        bag,
        cancellation: cancel,
        statusLabel: cancel
          ? `Dibatalkan (${cancelReturnStatusMeta(cancel.statusKembali).label})`
          : 'Terkeluarkan',
        statusClass: cancel ? 'text-red-700 font-medium' : 'text-emerald-700 font-semibold',
      });
    }

    // 3. Include any cancellation-only bag record
    for (const c of linkedCancels) {
      if (!c.nomorKantong) continue;
      const alreadyIncluded = rows.some(
        (r) => r.cancellation?.id === c.id || (c.bagId && r.bag?.id === c.bagId && !r.xm && !r.issue)
      );
      if (alreadyIncluded) continue;
      const bag = c.bagId ? bagMap.get(c.bagId) : undefined;
      rows.push({
        key: `btl-${c.id}`,
        nomorKantong: c.nomorKantong,
        komponen: c.komponen ? componentLabel(c.komponen) : '-',
        golDonor: c.golonganDarah ? `${c.golonganDarah}${c.rhesus === 'BELUM' ? '' : c.rhesus}` : '-',
        golResultLabel: '-',
        golResultClass: 'text-slate-500',
        bag,
        cancellation: c,
        statusLabel: `Dibatalkan (${cancelReturnStatusMeta(c.statusKembali).label})`,
        statusClass: 'text-red-700 font-medium',
      });
    }

    return rows;
  }, [linkedCrosses, linkedIssues, linkedCancels, bagMap, request]);

  // Summary counts
  const activeCrossMatchCount = linkedCrosses.filter((x) => x.hasil === 'cocok').length;
  const activeIssuedCount = linkedIssues.filter((iss) => {
    const b = bagMap.get(iss.bagId);
    return b ? b.status === 'keluar' : true;
  }).length;
  const latestCross = linkedCrosses.find((x) => x.hasil !== 'dibatalkan') || linkedCrosses[0];
  const latestIssue = linkedIssues[0];
  const formNumberDisplay =
    request?.nomorFormulir ||
    latestCross?.nomorFormulir ||
    latestIssue?.nomorFormulir ||
    linkedCancels.find((c) => c.nomorFormulir)?.nomorFormulir ||
    '';
  const dobDisplay =
    request?.tanggalLahirPasien ||
    latestCross?.tanggalLahirPasien ||
    latestIssue?.tanggalLahirPasien ||
    linkedCancels.find((c) => c.tanggalLahirPasien)?.tanggalLahirPasien ||
    '';
  const patientGolDisplay = request
    ? `${request.golonganDarah}${request.rhesus === 'BELUM' ? '' : request.rhesus}`
    : latestCross
      ? `${latestCross.golPasien}${latestCross.rhPasien}`
      : '-';
  const readyToIssueXm = linkedCrosses.find(
    (x) => x.hasil === 'cocok' && bagMap.get(x.bagId)?.status === 'reserved'
  );

  const anyExpiredIssued = linkedIssues.some((iss) => {
    const b = bagMap.get(iss.bagId);
    return b && b.tanggalExpired < iss.tanggalKeluar;
  });

  if (!request && !targetReqNo) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 print:bg-white print:p-0">
      <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col print:border-0 print:rounded-none print:max-h-none">
        {/* Header Bar */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0 print:hidden">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            <p className="text-xs font-mono text-slate-500 mt-0.5">
              No. Permintaan: {targetReqNo || '-'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              aria-label="Tutup preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Body */}
        <div className="overflow-y-auto p-6 space-y-5 text-sm">
          {/* Letterhead */}
          <div className="text-center border-b border-slate-200 pb-4">
            <p className="text-xs font-semibold tracking-wider text-red-700 uppercase">
              UTDRS · Bank Darah RS Tiara Bekasi
            </p>
            <h4 className="text-lg font-semibold text-slate-900 mt-1">
              Lembar Rekapitulasi Permintaan &amp; Transfusi Darah
            </h4>
            <p className="text-xs font-mono text-slate-600 mt-1">
              Nomor Permintaan: <strong className="text-slate-900">{targetReqNo || '-'}</strong>
              {formNumberDisplay && (
                <>
                  {' '}· No. Formulir: <strong className="text-slate-900">{formNumberDisplay}</strong>
                </>
              )}
            </p>
          </div>

          {anyExpiredIssued && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-xs text-red-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span>
                <strong>PERINGATAN:</strong> Salah satu kantong darah pada nomor permintaan ini
                memiliki tanggal kedaluwarsa sebelum tanggal pengeluaran.
              </span>
            </div>
          )}

          {/* Patient & Request Identity Block */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs p-4 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="space-y-2">
              <div>
                <span className="text-slate-500 block">No. Permintaan / Prioritas</span>
                <strong className="font-mono text-slate-900">{targetReqNo || '-'}</strong>
                {formNumberDisplay && (
                  <span className="font-mono text-slate-700"> · Form {formNumberDisplay}</span>
                )}
                {request && (
                  <>
                    {' '}·{' '}
                    <span className={urgencyMeta(request.sifat).colorClass}>
                      {urgencyMeta(request.sifat).label}
                    </span>
                  </>
                )}
              </div>
              <div>
                <span className="text-slate-500 block">Nama Pasien</span>
                <strong className="text-slate-900 text-sm">
                  {request?.namaPasien || latestCross?.namaPasien || latestIssue?.namaPasien || '-'}
                </strong>
                {dobDisplay && (
                  <span className="block text-[11px] font-mono text-slate-600 mt-0.5">
                    Tgl Lahir: {formatShortDate(dobDisplay)}
                  </span>
                )}
              </div>
              <div>
                <span className="text-slate-500 block">No. Rekam Medis (No. RM)</span>
                <strong className="font-mono text-slate-900 text-sm">
                  {request?.noRm || latestCross?.noRm || latestIssue?.noRm || '-'}
                </strong>
                {request && (
                  <span className="text-slate-600">
                    {' '}· {request.jenisKelamin}/{request.umurTahun} th · Hb{' '}
                    {request.kadarHb.toFixed(1)} g/dL
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <span className="text-slate-500 block">Ruangan / Instalasi</span>
                <strong className="text-slate-900">
                  {request?.ruangan || latestIssue?.ruanganTujuan || '-'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">Dokter Penanggung Jawab</span>
                <strong className="text-slate-900">{request?.dokterPeminta || '-'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Diagnosis</span>
                <strong className="text-slate-900">{request?.diagnosis || '-'}</strong>
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <span className="text-slate-500 block">Hasil Golongan Darah Pasien</span>
                <strong className="inline-block px-2 py-0.5 rounded bg-yellow-300 text-base font-bold text-red-600">
                  {patientGolDisplay}
                </strong>
                {latestCross && (
                  <span className="text-slate-600 ml-2 capitalize">
                    (Skrining: {latestCross.skriningAntibodi})
                  </span>
                )}
              </div>
              <div>
                <span className="text-slate-500 block">Permintaan &amp; Pemenuhan</span>
                <strong className="text-slate-900 font-mono tabular-nums">
                  {request
                    ? `${componentLabel(request.komponen)} · ${request.jumlahTerpenuhi}/${request.jumlahDiminta} keluar (${activeCrossMatchCount} cocok)`
                    : `${activeIssuedCount} keluar · ${activeCrossMatchCount} cocok`}
                </strong>
              </div>
              {request && (
                <div>
                  <span className="text-slate-500 block">Jenis Permintaan / Jaminan</span>
                  <strong className="text-slate-900">
                    {request.jenisPermintaan
                      ? BLOOD_REQUEST_TYPE_LABELS[request.jenisPermintaan]
                      : 'Permintaan darah'}
                  </strong>
                  {request.jaminan && (
                    <span className="text-slate-600"> · {request.jaminan}</span>
                  )}
                </div>
              )}
              {request && (
                <div>
                  <span className="text-slate-500 block">Status Permintaan</span>
                  <strong className={requestStatusMeta(request.status).colorClass}>
                    {requestStatusMeta(request.status).label}
                  </strong>
                </div>
              )}
            </div>
          </div>

          {/* Complete Date & Time Timeline */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 border border-slate-200 rounded-lg bg-white">
              <span className="text-slate-500 block">Tanggal &amp; Jam Permintaan</span>
              <strong className="font-mono text-slate-900 block mt-0.5">
                {request ? formatShortDate(request.tanggalPermintaan) : '-'}
              </strong>
              <span className="font-mono text-slate-700">{request?.jamPermintaan || '-'}</span>
            </div>
            <div className="p-3 border border-slate-200 rounded-lg bg-white">
              <span className="text-slate-500 block">Tanggal &amp; Jam Mulai Cross</span>
              <strong className="font-mono text-slate-900 block mt-0.5">
                {latestCross ? formatShortDate(latestCross.tanggalUji) : '-'}
              </strong>
              <span className="font-mono text-slate-700">{latestCross?.jamMulaiCross || '-'}</span>
            </div>
            <div className="p-3 border border-slate-200 rounded-lg bg-white">
              <span className="text-slate-500 block">Jam Selesai Cross</span>
              <strong className="font-mono text-slate-900 block mt-0.5">
                {latestCross?.jamSelesaiCross || '-'}
              </strong>
              <span className="text-[11px] text-slate-500">
                {calcDurationLabel(latestCross?.jamMulaiCross, latestCross?.jamSelesaiCross)
                  ? `Durasi ${calcDurationLabel(latestCross?.jamMulaiCross, latestCross?.jamSelesaiCross)}`
                  : latestCross?.pemeriksa || '-'}
              </span>
            </div>
            <div className="p-3 border border-slate-200 rounded-lg bg-white">
              <span className="text-slate-500 block">Tanggal &amp; Jam Pengeluaran</span>
              <strong className="font-mono text-emerald-700 block mt-0.5">
                {latestIssue ? formatShortDate(latestIssue.tanggalKeluar) : '-'}
              </strong>
              <span className="font-mono text-emerald-700">{latestIssue?.jamKeluar || '-'}</span>
            </div>
          </div>

          {/* All Blood Bags in ONE Table for this Request Number */}
          <div>
            <h5 className="text-xs font-semibold text-slate-900 mb-2">
              Daftar Seluruh Kantong Darah pada Nomor Permintaan Ini ({unifiedRows.length} kantong)
            </h5>
            {unifiedRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 border border-slate-200 rounded-lg bg-slate-50">
                Belum ada kantong darah yang dilakukan crossmatch atau pengeluaran untuk nomor
                permintaan ini.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-2.5 text-center font-medium">No</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">
                        Darah yang Di-Cross (No. Kantong)
                      </th>
                      <th className="py-2.5 px-3 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                        Hasil Gol. Darah
                      </th>
                      <th className="py-2.5 px-3 text-center font-medium whitespace-nowrap">
                        Hasil Cross (M/m/AK/DCT)
                      </th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">
                        Tgl &amp; Jam Cross
                      </th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">
                        Tgl &amp; Jam Keluar
                      </th>
                      <th className="py-2.5 px-3 text-left font-medium">Status / Keterangan</th>
                      {canEdit && onCancelBag && (
                        <th className="py-2.5 px-3 text-right font-medium print:hidden">Aksi</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {unifiedRows.map((row, idx) => {
                      const canCancelRow =
                        canEdit &&
                        onCancelBag &&
                        row.bag &&
                        (row.bag.status === 'reserved' || row.bag.status === 'keluar');
                      const isExpired =
                        row.bag && row.issue && row.bag.tanggalExpired < row.issue.tanggalKeluar;

                      return (
                        <tr key={row.key} className="align-top">
                          <td className="py-2.5 px-2.5 text-center font-mono text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-mono font-semibold text-slate-900">
                              {row.nomorKantong}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {row.komponen} · Donor {row.golDonor}
                            </div>
                            {isExpired && (
                              <div className="text-[10px] font-semibold text-red-700 mt-0.5">
                                EXPIRED ({formatShortDate(row.bag!.tanggalExpired)})
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 bg-yellow-300 font-bold text-red-600 whitespace-nowrap">
                            <div>{row.golResultLabel}</div>
                            {row.xm && (
                              <div className="text-[10px] text-red-700 font-semibold capitalize">
                                Skrining: {row.xm.skriningAntibodi}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            {row.xm ? (
                              <>
                                <div className="font-mono text-slate-900">
                                  {row.xm.mayor}/{row.xm.minor}/{row.xm.autokontrol}/{row.xm.dctIat}
                                </div>
                                <div className={crossmatchResultMeta(row.xm.hasil).colorClass}>
                                  {crossmatchResultMeta(row.xm.hasil).label}
                                </div>
                              </>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono">
                            {row.xm ? (
                              <>
                                <div className="text-slate-900">
                                  {formatShortDate(row.xm.tanggalUji)}
                                </div>
                                <div className="text-[11px] text-slate-600">
                                  {row.xm.jamMulaiCross || '-'} – {row.xm.jamSelesaiCross || '-'}
                                </div>
                              </>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono">
                            {row.issue ? (
                              <>
                                <div className="text-emerald-700 font-medium">
                                  {formatShortDate(row.issue.tanggalKeluar)}
                                </div>
                                <div className="text-[11px] text-slate-600">
                                  {row.issue.jamKeluar || '-'} · {row.issue.pengambil}
                                </div>
                              </>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className={row.statusClass}>{row.statusLabel}</div>
                            {row.cancellation && (
                              <div className="text-[10px] text-slate-600 mt-0.5 leading-snug">
                                {formatShortDate(row.cancellation.tanggalBatal)}{' '}
                                {row.cancellation.jamBatal} · Oleh:{' '}
                                <strong>{row.cancellation.dibatalkanOleh}</strong> ·{' '}
                                {row.cancellation.alasanBatal}
                              </div>
                            )}
                          </td>
                          {canEdit && onCancelBag && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap print:hidden">
                              {canCancelRow && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onCancelBag({
                                      crossmatch: row.xm,
                                      issue: row.issue,
                                      bag: row.bag,
                                      request: request || undefined,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  Batal
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Cancellation History Section (if any) */}
          {linkedCancels.length > 0 && (
            <div className="border-t border-slate-200 pt-4">
              <h5 className="text-xs font-semibold text-slate-900 mb-2">
                Catatan Pembatalan Terkait ({linkedCancels.length})
              </h5>
              <div className="space-y-1.5 text-xs">
                {linkedCancels.map((c) => (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-lg bg-red-50/60 border border-red-200 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <strong className="font-mono text-red-800">{c.nomorPembatalan}</strong> ·{' '}
                      <span className="text-slate-700">{cancellationSourceLabel(c.sumberBatal)}</span>{' '}
                      {c.nomorKantong && (
                        <>
                          · Kantong <strong className="font-mono">{c.nomorKantong}</strong>
                        </>
                      )}{' '}
                      — <span>{c.alasanBatal}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 font-mono">
                      {formatShortDate(c.tanggalBatal)} {c.jamBatal} · Oleh: {c.dibatalkanOleh}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {request?.catatan && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">
              <span className="text-slate-500 font-medium block mb-0.5">Catatan Permintaan:</span>
              {request.catatan}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3.5 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 bg-slate-50 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            Tutup
          </button>
          {canEdit &&
            onStartCrossmatch &&
            request &&
            request.status !== 'terdistribusi' &&
            request.status !== 'batal' && (
              <button
                type="button"
                onClick={() => {
                  const id = request.id;
                  onClose();
                  onStartCrossmatch(id);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                Proses Crossmatch
              </button>
            )}
          {canEdit && onProceedToIssue && readyToIssueXm && (
            <button
              type="button"
              onClick={() => {
                const id = readyToIssueXm.id;
                onClose();
                onProceedToIssue(id);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              <ArrowRightFromLine className="w-3.5 h-3.5" />
              Keluarkan Darah Siap Diambil
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
