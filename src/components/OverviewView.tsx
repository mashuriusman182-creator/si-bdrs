import { useMemo } from 'react';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, ArrowRight, Database } from 'lucide-react';
import type {
  ActiveTab,
  BloodBag,
  BloodIssue,
  BloodRequest,
  ColdStorageLog,
  CrossmatchRecord,
  PmiReceipt,
} from '../types/bloodBank';
import { BLOOD_COMPONENTS, BLOOD_GROUPS } from '../types/bloodBank';
import {
  componentLabel,
  daysUntil,
  formatShortDate,
  requestStatusMeta,
  urgencyMeta,
} from '../lib/utils';
import { buildDroppingBagRows, DroppingCharts } from './DroppingCharts';

interface OverviewViewProps {
  bags: BloodBag[];
  receipts: PmiReceipt[];
  requests: BloodRequest[];
  crossmatches: CrossmatchRecord[];
  issues: BloodIssue[];
  tempLogs: ColdStorageLog[];
  onNavigate: (tab: ActiveTab) => void;
  onOpenDroppingReport?: () => void;
  onSeedDemo: () => Promise<void>;
  seeding: boolean;
  hasAnyData: boolean;
}

export function OverviewView({
  bags,
  receipts,
  requests,
  issues,
  tempLogs,
  onNavigate,
  onOpenDroppingReport,
  onSeedDemo,
  seeding,
  hasAnyData,
}: OverviewViewProps) {
  const stats = useMemo(() => {
    const tersedia = bags.filter((b) => b.status === 'tersedia' && b.hasilImltd === 'non_reaktif');
    const reserved = bags.filter((b) => b.status === 'reserved');
    const karantina = bags.filter((b) => b.status === 'karantina');
    const nearExpiry = tersedia.filter((b) => {
      const d = daysUntil(b.tanggalExpired);
      return d >= 0 && d <= 7;
    });
    const expiredActive = tersedia.filter((b) => daysUntil(b.tanggalExpired) < 0);
    const pendingReq = requests.filter(
      (r) => r.status === 'menunggu' || r.status === 'proses_crossmatch'
    );
    const citoReq = pendingReq.filter((r) => r.sifat === 'cito');
    const readyReq = requests.filter((r) => r.status === 'siap_diambil');
    const tempAlert = tempLogs.filter((l) => l.statusSuhu !== 'normal').slice(0, 3);

    return {
      tersediaCount: tersedia.length,
      reservedCount: reserved.length,
      karantinaCount: karantina.length,
      nearExpiryCount: nearExpiry.length + expiredActive.length,
      pendingReqCount: pendingReq.length,
      citoCount: citoReq.length,
      readyReqCount: readyReq.length,
      issuesCount: issues.length,
      tempAlert,
    };
  }, [bags, requests, issues, tempLogs]);

  // Matrix ABO x Component for available stock
  const matrix = useMemo(() => {
    const activeBags = bags.filter(
      (b) => b.status === 'tersedia' && b.hasilImltd === 'non_reaktif'
    );
    return BLOOD_GROUPS.map((gol) => {
      const row: Record<string, number | string> = { golongan: gol };
      let total = 0;
      for (const comp of BLOOD_COMPONENTS) {
        const count = activeBags.filter(
          (b) => b.golonganDarah === gol && b.komponen === comp.code
        ).length;
        row[comp.code] = count;
        total += count;
      }
      row.total = total;
      return row;
    });
  }, [bags]);

  const chartData = useMemo(() => {
    const activeBags = bags.filter(
      (b) => b.status === 'tersedia' && b.hasilImltd === 'non_reaktif'
    );
    return BLOOD_GROUPS.map((gol) => ({
      name: `Gol ${gol}`,
      PRC: activeBags.filter(
        (b) =>
          b.golonganDarah === gol &&
          (b.komponen === 'PRC' || b.komponen === 'PRC_LEUKO' || b.komponen === 'PCLR')
      ).length,
      WB: activeBags.filter((b) => b.golonganDarah === gol && b.komponen === 'WB').length,
      TC: activeBags.filter(
        (b) =>
          b.golonganDarah === gol &&
          (b.komponen === 'TC' || b.komponen === 'TC_APHERESIS' || b.komponen === 'TC_POOL')
      ).length,
      FFP: activeBags.filter((b) => b.golonganDarah === gol && b.komponen === 'FFP').length,
      Lainnya: activeBags.filter(
        (b) => b.golonganDarah === gol && (b.komponen === 'CRYO' || b.komponen === 'WE')
      ).length,
    }));
  }, [bags]);

  const urgentQueue = useMemo(
    () =>
      requests
        .filter((r) => r.status !== 'terdistribusi' && r.status !== 'batal')
        .sort((a, b) => {
          const rank = { cito: 0, urgent: 1, rutin: 2 };
          return rank[a.sifat] - rank[b.sifat];
        }),
    [requests]
  );

  const queuePagination = useTablePagination(urgentQueue, 10);

  const recentIssues = useMemo(() => issues.slice(0, 5), [issues]);

  const droppingRows = useMemo(() => buildDroppingBagRows(bags, receipts), [bags, receipts]);
  const activeReceiptCount = useMemo(
    () => receipts.filter((r) => r.status !== 'dibatalkan').length,
    [receipts]
  );

  return (
    <div className="space-y-6">
      {/* Empty database onboarding CTA */}
      {!hasAnyData && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Database UTDRS masih kosong
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Mulai dengan mencatat penerimaan PMI baru, atau muat contoh data awal (2 BAST PMI,
              10 kantong darah, 3 permintaan ruangan, dan 3 log suhu) untuk mencoba alur kerja.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onSeedDemo}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Memuat Data...' : 'Muat Data Awal (Demo)'}
            </button>
          </div>
        </div>
      )}

      {/* Alerts band */}
      {(stats.citoCount > 0 || stats.nearExpiryCount > 0 || stats.tempAlert.length > 0) && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-950">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Perhatian operasional:{' '}
              {[
                stats.citoCount > 0 ? `${stats.citoCount} permintaan Cito menunggu` : '',
                stats.nearExpiryCount > 0
                  ? `${stats.nearExpiryCount} kantong mendekati/lewat kedaluwarsa`
                  : '',
                stats.tempAlert.length > 0 ? `${stats.tempAlert.length} log suhu di luar batas` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              onNavigate(stats.citoCount > 0 ? 'permintaan' : 'stok')
            }
            className="text-xs font-semibold text-amber-900 hover:underline whitespace-nowrap cursor-pointer"
          >
            Tindak Lanjuti
          </button>
        </div>
      )}

      {/* Primary KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Stok Tersedia (Non-Reaktif)</p>
          <p className="text-3xl font-semibold text-slate-900 font-mono tabular-nums mt-2">
            {stats.tersediaCount}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            {stats.reservedCount} terpesan · {stats.karantinaCount} karantina
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Permintaan Aktif</p>
          <p className="text-3xl font-semibold text-slate-900 font-mono tabular-nums mt-2">
            {stats.pendingReqCount}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            {stats.citoCount > 0 ? (
              <span className="text-red-700 font-medium">{stats.citoCount} Cito</span>
            ) : (
              '0 Cito'
            )}{' '}
            · {stats.readyReqCount} siap diambil
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Kedaluwarsa ≤ 7 Hari</p>
          <p
            className={`text-3xl font-semibold font-mono tabular-nums mt-2 ${
              stats.nearExpiryCount > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {stats.nearExpiryCount}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">Prioritas distribusi FEFO</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Total Pengeluaran</p>
          <p className="text-3xl font-semibold text-slate-900 font-mono tabular-nums mt-2">
            {stats.issuesCount}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">Kantong terdistribusi ke ruangan</p>
        </div>
      </div>

      {/* Main split: ABO Matrix + Distribution Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Matriks Stok Tersedia per Golongan &amp; Komponen
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hanya menghitung kantong berstatus Tersedia dan IMLTD Non-Reaktif
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stok')}
              className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-800 whitespace-nowrap cursor-pointer"
            >
              Kelola Stok
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-3 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">Golongan</th>
                  {BLOOD_COMPONENTS.map((c) => (
                    <th key={c.code} className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                      {c.shortLabel}
                    </th>
                  ))}
                  <th className="py-2.5 pl-4 text-right font-semibold text-slate-700">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {matrix.map((row) => (
                  <tr key={row.golongan as string} className="hover:bg-slate-50">
                    <td className="py-3 px-3 font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                      Golongan {row.golongan}
                    </td>
                    {BLOOD_COMPONENTS.map((c) => {
                      const val = Number(row[c.code] ?? 0);
                      return (
                        <td
                          key={c.code}
                          className={`py-3 px-2 text-right font-mono tabular-nums ${
                            val === 0 ? 'text-slate-300' : 'text-slate-800'
                          }`}
                        >
                          {val}
                        </td>
                      );
                    })}
                    <td className="py-3 pl-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {row.total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-900">Distribusi Golongan Darah</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Perbandingan stok PRC/PCLR/Leuko, WB, TC/Aph/Pool, dan FFP siap pakai
          </p>
          <div className="h-56 w-full mt-auto">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="PRC" stackId="a" fill="#b91c1c" radius={[0, 0, 0, 0]} />
                <Bar dataKey="WB" stackId="a" fill="#dc2626" />
                <Bar dataKey="TC" stackId="a" fill="#d97706" />
                <Bar dataKey="FFP" stackId="a" fill="#0284c7" />
                <Bar dataKey="Lainnya" stackId="a" fill="#64748b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-red-700 inline-block rounded-xs" />
              PRC/PCLR/Leuko
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-red-600 inline-block rounded-xs" />
              WB
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-amber-600 inline-block rounded-xs" />
              TC/Aph/Pool
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-sky-600 inline-block rounded-xs" />
              FFP
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-slate-500 inline-block rounded-xs" />
              Cryo/WE
            </span>
          </div>
        </div>
      </div>

      {/* Dropping / Penerimaan PMI Charts */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Ringkasan Dropping / Penerimaan PMI
            </h2>
            <p className="text-xs text-slate-500">
              {droppingRows.length} kantong dari {activeReceiptCount} dokumen BAST aktif
            </p>
          </div>
          <button
            type="button"
            onClick={() => (onOpenDroppingReport ? onOpenDroppingReport() : onNavigate('laporan'))}
            className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-800 whitespace-nowrap cursor-pointer"
          >
            Laporan Dropping
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <DroppingCharts
          rows={droppingRows}
          emptyMessage="Belum ada data dropping / penerimaan PMI untuk ditampilkan."
        />
      </div>

      {/* Bottom split: Active Requests Queue & Recent Issues */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Antrean Permintaan Aktif</h2>
            <button
              type="button"
              onClick={() => onNavigate('permintaan')}
              className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              Lihat Semua
            </button>
          </div>
          {urgentQueue.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Tidak ada permintaan aktif yang menunggu diproses.
            </div>
          ) : (
            <>
              <TableRowLimitBar
                limit={queuePagination.limit}
                onLimitChange={queuePagination.setLimit}
                totalItems={queuePagination.totalItems}
                startIndex={queuePagination.startIndex}
                endIndex={queuePagination.endIndex}
                page={queuePagination.page}
                totalPages={queuePagination.totalPages}
                onPageChange={queuePagination.setPage}
                label="permintaan"
              />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-5 text-left font-medium">Pasien / Ruangan</th>
                    <th className="py-2.5 px-3 text-left font-medium">Kebutuhan</th>
                    <th className="py-2.5 px-3 text-left font-medium">Prioritas</th>
                    <th className="py-2.5 px-5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {queuePagination.visibleItems.map((req) => {
                    const st = requestStatusMeta(req.status);
                    const ug = urgencyMeta(req.sifat);
                    return (
                      <tr key={req.id} className="hover:bg-slate-50">
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-900">{req.namaPasien}</div>
                          <div className="text-xs text-slate-500">
                            <span className="font-mono">{req.noRm}</span> · {req.ruangan}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-800 whitespace-nowrap">
                          {componentLabel(req.komponen)}{' '}
                          <span className="font-semibold">
                            {req.golonganDarah}
                            {req.rhesus === 'BELUM' ? '' : req.rhesus}
                          </span>{' '}
                          ·{' '}
                          <span className="font-mono tabular-nums">
                            {req.jumlahTerpenuhi}/{req.jumlahDiminta}
                          </span>
                        </td>
                        <td className={`py-3 px-3 text-xs whitespace-nowrap ${ug.colorClass}`}>
                          {ug.label}
                        </td>
                        <td className={`py-3 px-5 text-xs text-right whitespace-nowrap ${st.colorClass}`}>
                          {st.label}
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

        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Pengeluaran Terbaru</h2>
            <button
              type="button"
              onClick={() => onNavigate('pengeluaran')}
              className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              Riwayat
            </button>
          </div>
          {recentIssues.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Belum ada kantong darah yang dikeluarkan.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentIssues.map((issue) => (
                <li key={issue.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {issue.namaPasien} · {issue.ruanganTujuan}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      <span className="font-mono">{issue.nomorKantong}</span> ·{' '}
                      {componentLabel(issue.komponen)} {issue.golonganDarah}
                      {issue.rhesus}
                    </p>
                  </div>
                  <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
                    {formatShortDate(issue.tanggalKeluar)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
