import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BLOOD_COMPONENTS,
  BLOOD_GROUPS,
  type BloodBag,
  type BloodComponent,
  type BloodGroup,
  type PmiReceipt,
} from '../types/bloodBank';

export interface DroppingBagRow {
  bag: BloodBag;
  receipt: PmiReceipt;
  tanggalTerima: string;
  nomorBast: string;
}

export function buildDroppingBagRows(
  bags: BloodBag[],
  receipts: PmiReceipt[],
  filters?: {
    dateFrom?: string;
    dateTo?: string;
    komponen?: BloodComponent | 'semua';
    golongan?: BloodGroup | 'semua';
  }
): DroppingBagRow[] {
  const receiptMap = new Map<string, PmiReceipt>();
  for (const r of receipts) {
    if (r.status !== 'dibatalkan') {
      receiptMap.set(r.id, r);
    }
  }

  const fFrom =
    filters?.dateFrom && filters?.dateTo
      ? filters.dateFrom <= filters.dateTo
        ? filters.dateFrom
        : filters.dateTo
      : filters?.dateFrom || '';
  const fTo =
    filters?.dateFrom && filters?.dateTo
      ? filters.dateFrom <= filters.dateTo
        ? filters.dateTo
        : filters.dateFrom
      : filters?.dateTo || '';

  const rows: DroppingBagRow[] = [];
  for (const bag of bags) {
    const rec = receiptMap.get(bag.receiptId);
    if (!rec) continue;
    const tgl = (rec.tanggalTerima || '').slice(0, 10);
    if (fFrom && tgl < fFrom) continue;
    if (fTo && tgl > fTo) continue;
    if (filters?.komponen && filters.komponen !== 'semua' && bag.komponen !== filters.komponen) {
      continue;
    }
    if (
      filters?.golongan &&
      filters.golongan !== 'semua' &&
      bag.golonganDarah !== filters.golongan
    ) {
      continue;
    }
    rows.push({
      bag,
      receipt: rec,
      tanggalTerima: rec.tanggalTerima,
      nomorBast: rec.nomorBast,
    });
  }

  return rows.sort((a, b) =>
    `${b.tanggalTerima} ${b.nomorBast} ${b.bag.nomorKantong}`.localeCompare(
      `${a.tanggalTerima} ${a.nomorBast} ${a.bag.nomorKantong}`
    )
  );
}

interface DroppingChartsProps {
  rows: DroppingBagRow[];
  emptyMessage?: string;
}

export function DroppingCharts({
  rows,
  emptyMessage = 'Belum ada data kantong dropping PMI pada filter ini.',
}: DroppingChartsProps) {
  const byComponentData = useMemo(() => {
    const counts = new Map<
      BloodComponent,
      { A: number; B: number; AB: number; O: number; total: number }
    >();
    for (const c of BLOOD_COMPONENTS) {
      counts.set(c.code, { A: 0, B: 0, AB: 0, O: 0, total: 0 });
    }
    for (const row of rows) {
      const entry = counts.get(row.bag.komponen);
      if (!entry) continue;
      entry[row.bag.golonganDarah] += 1;
      entry.total += 1;
    }
    const active = BLOOD_COMPONENTS.map((c) => {
      const e = counts.get(c.code)!;
      return {
        name: c.shortLabel,
        fullName: c.label,
        A: e.A,
        B: e.B,
        AB: e.AB,
        O: e.O,
        total: e.total,
      };
    });
    const nonZero = active.filter((d) => d.total > 0);
    return nonZero.length > 0 ? nonZero : active.slice(0, 5);
  }, [rows]);

  const byGroupData = useMemo(() => {
    return BLOOD_GROUPS.map((gol) => {
      const subset = rows.filter((r) => r.bag.golonganDarah === gol);
      return {
        name: `Gol ${gol}`,
        PRC: subset.filter(
          (r) =>
            r.bag.komponen === 'PRC' ||
            r.bag.komponen === 'PRC_LEUKO' ||
            r.bag.komponen === 'PCLR'
        ).length,
        WB: subset.filter((r) => r.bag.komponen === 'WB').length,
        TC: subset.filter(
          (r) =>
            r.bag.komponen === 'TC' ||
            r.bag.komponen === 'TC_APHERESIS' ||
            r.bag.komponen === 'TC_POOL'
        ).length,
        FFP: subset.filter((r) => r.bag.komponen === 'FFP').length,
        Lainnya: subset.filter(
          (r) => r.bag.komponen === 'CRYO' || r.bag.komponen === 'WE'
        ).length,
      };
    });
  }, [rows]);

  if (rows.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
      {/* Grafik 1: Dropping per Komponen Darah */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col print:break-inside-avoid">
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Grafik Dropping per Komponen Darah
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Jumlah kantong diterima dari PMI dikelompokkan menurut komponen &amp; golongan ABO
          </p>
        </div>
        <div className="h-60 w-full mt-auto">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byComponentData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: '#475569' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#475569' }}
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
              <Bar dataKey="A" name="Gol A" stackId="gol" fill="#b91c1c" />
              <Bar dataKey="B" name="Gol B" stackId="gol" fill="#0284c7" />
              <Bar dataKey="AB" name="Gol AB" stackId="gol" fill="#d97706" />
              <Bar dataKey="O" name="Gol O" stackId="gol" fill="#0f766e" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-red-700 inline-block rounded-xs" />
            Gol A
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-sky-600 inline-block rounded-xs" />
            Gol B
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-amber-600 inline-block rounded-xs" />
            Gol AB
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-teal-700 inline-block rounded-xs" />
            Gol O
          </span>
        </div>
      </div>

      {/* Grafik 2: Dropping per Golongan Darah */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col print:break-inside-avoid">
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Grafik Dropping per Golongan Darah
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Perbandingan jumlah kantong dropping per golongan ABO dan jenis komponen
          </p>
        </div>
        <div className="h-60 w-full mt-auto">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byGroupData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 12, fill: '#475569' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#475569' }}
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
              <Bar dataKey="PRC" name="PRC/PCLR/Leuko" stackId="comp" fill="#b91c1c" />
              <Bar dataKey="WB" name="WB" stackId="comp" fill="#dc2626" />
              <Bar dataKey="TC" name="TC/Aph/Pool" stackId="comp" fill="#d97706" />
              <Bar dataKey="FFP" name="FFP" stackId="comp" fill="#0284c7" />
              <Bar
                dataKey="Lainnya"
                name="Cryo/WE"
                stackId="comp"
                fill="#64748b"
                radius={[4, 4, 0, 0]}
              />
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
  );
}
