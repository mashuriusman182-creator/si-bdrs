import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightFromLine,
  Droplets,
  FlaskConical,
  PackagePlus,
  Search,
  SearchCode,
  UserRoundSearch,
  X,
} from 'lucide-react';
import type {
  BloodBag,
  BloodIssue,
  BloodRequest,
  CrossmatchRecord,
  PmiReceipt,
} from '../types/bloodBank';
import {
  antibodyScreenMeta,
  bagStatusMeta,
  componentLabel,
  crossmatchResultMeta,
  daysUntil,
  formatShortDate,
  normalizeBagNumber,
} from '../lib/utils';

interface BagTraceabilityViewProps {
  bags: BloodBag[];
  receipts: PmiReceipt[];
  requests: BloodRequest[];
  crossmatches: CrossmatchRecord[];
  issues: BloodIssue[];
  preselectedBagNumber: string | null;
  onClearPreselect: () => void;
  onOpenPatient: (noRm: string) => void;
}

export function BagTraceabilityView({
  bags,
  receipts,
  requests,
  crossmatches,
  issues,
  preselectedBagNumber,
  onClearPreselect,
  onOpenPatient,
}: BagTraceabilityViewProps) {
  const [queryText, setQueryText] = useState('');
  const [selectedBagId, setSelectedBagId] = useState<string | null>(null);

  const receiptMap = useMemo(() => new Map(receipts.map((r) => [r.id, r])), [receipts]);
  const reqMap = useMemo(() => new Map(requests.map((r) => [r.id, r])), [requests]);

  useEffect(() => {
    if (preselectedBagNumber) {
      const norm = normalizeBagNumber(preselectedBagNumber);
      setQueryText(preselectedBagNumber);
      const found = bags.find((b) => normalizeBagNumber(b.nomorKantong) === norm);
      if (found) {
        setSelectedBagId(found.id);
      }
      onClearPreselect();
    }
  }, [preselectedBagNumber, bags, onClearPreselect]);

  const matchingBags = useMemo(() => {
    const q = normalizeBagNumber(queryText);
    if (!q) return bags.slice(0, 12);
    return bags
      .filter((b) => normalizeBagNumber(b.nomorKantong).includes(q))
      .slice(0, 20);
  }, [bags, queryText]);

  const activeBag = useMemo(() => {
    if (selectedBagId) {
      const byId = bags.find((b) => b.id === selectedBagId);
      if (byId) return byId;
    }
    const q = normalizeBagNumber(queryText);
    if (!q) return null;
    return bags.find((b) => normalizeBagNumber(b.nomorKantong) === q) || null;
  }, [bags, selectedBagId, queryText]);

  const bagReceipt = activeBag ? receiptMap.get(activeBag.receiptId) || null : null;

  const bagCrossmatches = useMemo(() => {
    if (!activeBag) return [];
    const norm = normalizeBagNumber(activeBag.nomorKantong);
    return crossmatches
      .filter(
        (xm) => xm.bagId === activeBag.id || normalizeBagNumber(xm.nomorKantong) === norm
      )
      .sort((a, b) => b.tanggalUji.localeCompare(a.tanggalUji));
  }, [activeBag, crossmatches]);

  const bagIssues = useMemo(() => {
    if (!activeBag) return [];
    const norm = normalizeBagNumber(activeBag.nomorKantong);
    return issues
      .filter((iss) => iss.bagId === activeBag.id || normalizeBagNumber(iss.nomorKantong) === norm)
      .sort((a, b) => b.tanggalKeluar.localeCompare(a.tanggalKeluar));
  }, [activeBag, issues]);

  const handleClear = () => {
    setQueryText('');
    setSelectedBagId(null);
  };

  return (
    <div className="space-y-6">
      {/* Search box */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => {
                setQueryText(e.target.value.toUpperCase());
                setSelectedBagId(null);
              }}
              placeholder="Ketik atau pindai nomor kantong darah (contoh: JKT-2612-00141)..."
              className="w-full pl-10 pr-10 py-2.5 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
            />
            {queryText && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="Hapus pencarian"
                className="p-1 text-slate-400 hover:text-slate-700 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Total {bags.length} kantong terdaftar
          </span>
        </div>

        {/* Quick selectable matching bags */}
        {matchingBags.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">
              {queryText ? 'Hasil pencarian kantong:' : 'Pilih cepat kantong terdaftar:'}
            </p>
            <div className="flex flex-wrap gap-2">
              {matchingBags.map((b) => {
                const isSelected = activeBag?.id === b.id;
                const st = bagStatusMeta(b.status);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setSelectedBagId(b.id);
                      setQueryText(b.nomorKantong);
                    }}
                    className={`px-3 py-1.5 text-xs border rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-red-50 border-red-300 text-red-900 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-mono">{b.nomorKantong}</span> ·{' '}
                    <span>{componentLabel(b.komponen)}</span>{' '}
                    <span>
                      {b.golonganDarah}
                      {b.rhesus}
                    </span>{' '}
                    <span className={isSelected ? 'text-red-700' : st.colorClass}>
                      ({st.label})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Empty / Not found */}
      {!activeBag ? (
        <div className="bg-white border border-slate-200 rounded-xl py-16 px-6 text-center">
          <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
            <SearchCode className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            {queryText
              ? 'Nomor kantong tidak ditemukan'
              : 'Pilih atau pindai nomor kantong darah'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {queryText
              ? `Tidak ada data kantong dengan nomor "${queryText}". Periksa kembali penulisan atau pilih dari daftar di atas.`
              : 'Seluruh riwayat perjalanan kantong mulai dari penerimaan UTD PMI, penyimpanan, uji silang serasi (crossmatch), hingga pengeluaran ke ruangan akan tampil di sini.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Bag header summary card */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-100">
              <div>
                <p className="text-xs font-medium text-slate-500">Nomor Kantong Darah</p>
                <h2 className="text-2xl font-semibold font-mono text-slate-900 mt-0.5">
                  {activeBag.nomorKantong}
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  {componentLabel(activeBag.komponen)} · Golongan{' '}
                  <strong className="text-slate-900">
                    {activeBag.golonganDarah}
                    {activeBag.rhesus}
                  </strong>{' '}
                  · <span className="font-mono">{activeBag.volumeMl} mL</span>
                </p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs text-slate-500">Status Saat Ini</p>
                <p className={`text-base font-semibold mt-0.5 ${bagStatusMeta(activeBag.status).colorClass}`}>
                  {bagStatusMeta(activeBag.status).label}
                </p>
                {activeBag.reservedPasien && (
                  <p className="text-xs text-sky-700 mt-0.5">
                    Terpesan untuk: {activeBag.reservedPasien}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5 text-xs">
              <div>
                <span className="text-slate-500 block">Asal UTD PMI</span>
                <strong className="text-slate-900">{activeBag.asalPmi}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Tanggal Aftap / Kedaluwarsa</span>
                <strong className="font-mono text-slate-900">
                  {formatShortDate(activeBag.tanggalAftap)} s/d{' '}
                  {formatShortDate(activeBag.tanggalExpired)}
                </strong>
                {activeBag.status === 'tersedia' && (
                  <span
                    className={`block mt-0.5 ${
                      daysUntil(activeBag.tanggalExpired) < 0
                        ? 'text-red-700 font-medium'
                        : daysUntil(activeBag.tanggalExpired) <= 7
                          ? 'text-amber-700 font-medium'
                          : 'text-slate-500'
                    }`}
                  >
                    {daysUntil(activeBag.tanggalExpired) < 0
                      ? `Lewat ${Math.abs(daysUntil(activeBag.tanggalExpired))} hari`
                      : `Sisa ${daysUntil(activeBag.tanggalExpired)} hari`}
                  </span>
                )}
              </div>
              <div>
                <span className="text-slate-500 block">Skrining IMLTD</span>
                <strong
                  className={
                    activeBag.hasilImltd === 'reaktif' ? 'text-red-700' : 'text-emerald-700'
                  }
                >
                  {activeBag.hasilImltd === 'reaktif' ? 'Reaktif (Karantina)' : 'Non-Reaktif'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">Lokasi Penyimpanan</span>
                <strong className="text-slate-900">{activeBag.lokasiSimpan || '-'}</strong>
              </div>
            </div>
            {activeBag.catatan && (
              <p className="mt-4 pt-4 border-t border-slate-100 text-xs text-slate-600">
                Catatan kantong: {activeBag.catatan}
              </p>
            )}
          </div>

          {/* 4-Stage Traceability Timeline */}
          <div className="space-y-4">
            {/* Stage 1: PMI Receipt */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex gap-4">
              <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <PackagePlus className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    1. Penerimaan dari UTD PMI
                  </h3>
                  {bagReceipt && (
                    <span className="text-xs font-mono text-slate-500">
                      {formatShortDate(bagReceipt.tanggalTerima)}
                    </span>
                  )}
                </div>
                {bagReceipt ? (
                  <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-600">
                    <div>
                      No. BAST:{' '}
                      <strong className="font-mono text-slate-900">{bagReceipt.nomorBast}</strong>
                      {bagReceipt.status === 'dibatalkan' && (
                        <span className="ml-1.5 text-red-700 font-semibold">(Dibatalkan)</span>
                      )}
                    </div>
                    <div>
                      Suhu Coolbox:{' '}
                      <strong className="font-mono text-slate-900">
                        {bagReceipt.suhuCoolbox.toFixed(1)} °C
                      </strong>
                    </div>
                    <div>
                      Pengirim / Penerima:{' '}
                      <strong className="text-slate-900">
                        {bagReceipt.petugasPengirim} / {bagReceipt.petugasPenerima}
                      </strong>
                    </div>
                    {bagReceipt.catatan && (
                      <div className="sm:col-span-3 text-slate-500">
                        Catatan BAST: {bagReceipt.catatan}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 mt-1">
                    Data BAST penerimaan induk tidak ditemukan (mungkin sudah dihapus).
                  </p>
                )}
              </div>
            </div>

            {/* Stage 2: Crossmatch History */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex gap-4">
              <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <FlaskConical className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    2. Riwayat Crossmatch ({bagCrossmatches.length})
                  </h3>
                </div>
                {bagCrossmatches.length === 0 ? (
                  <p className="text-xs text-slate-500 mt-1.5">
                    Kantong ini belum pernah menjalani uji silang serasi (crossmatch).
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {bagCrossmatches.map((xm) => {
                      const res = crossmatchResultMeta(xm.hasil);
                      const scr = antibodyScreenMeta(xm.skriningAntibodi);
                      const req = reqMap.get(xm.requestId);
                      return (
                        <div
                          key={xm.id}
                          className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-slate-900">
                                {xm.nomorCrossmatch}
                              </span>
                              <span className={res.colorClass}>{res.label}</span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono text-slate-600">
                                {formatShortDate(xm.tanggalUji)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenPatient(xm.noRm)}
                              className="inline-flex items-center gap-1 text-red-700 hover:underline font-medium cursor-pointer"
                            >
                              <UserRoundSearch className="w-3.5 h-3.5" />
                              Lihat Pasien
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-600">
                            <div>
                              Pasien: <strong className="text-slate-900">{xm.namaPasien}</strong> (
                              <span className="font-mono">{xm.noRm}</span>)
                              {req && <span className="block text-slate-500">{req.ruangan}</span>}
                            </div>
                            <div>
                              Hasil Uji:{' '}
                              <span className="font-mono text-slate-900">
                                Mayor {xm.mayor}, Minor {xm.minor}, AK {xm.autokontrol}, DCT{' '}
                                {xm.dctIat}
                              </span>
                              <span className="block">
                                Screening Antibodi:{' '}
                                <span className={scr.colorClass}>{scr.label}</span>
                              </span>
                            </div>
                            <div>
                              Gol Pasien/Donor:{' '}
                              <strong className="text-slate-900">
                                {xm.golPasien}
                                {xm.rhPasien} / {xm.golDonor}
                                {xm.rhDonor}
                              </strong>
                              <span className="block">Pemeriksa: {xm.pemeriksa}</span>
                            </div>
                          </div>
                          {xm.catatan && (
                            <p className="text-slate-500 pt-1 border-t border-slate-200/70">
                              Catatan: {xm.catatan}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Stage 3: Blood Issue / Distribution */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex gap-4">
              <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <ArrowRightFromLine className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-slate-900">
                  3. Pengeluaran &amp; Transfusi ke Ruangan ({bagIssues.length})
                </h3>
                {bagIssues.length === 0 ? (
                  <p className="text-xs text-slate-500 mt-1.5">
                    Kantong ini belum dikeluarkan ke ruangan.
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {bagIssues.map((iss) => (
                      <div
                        key={iss.id}
                        className="p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-lg text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-slate-900">
                              {iss.nomorPengeluaran}
                            </span>
                            <span className="text-emerald-800 font-medium">Terdistribusi</span>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono text-slate-600">
                              {formatShortDate(iss.tanggalKeluar)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenPatient(iss.noRm)}
                            className="inline-flex items-center gap-1 text-red-700 hover:underline font-medium cursor-pointer"
                          >
                            <UserRoundSearch className="w-3.5 h-3.5" />
                            Lihat Pasien
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-700">
                          <div>
                            Pasien: <strong className="text-slate-900">{iss.namaPasien}</strong> (
                            <span className="font-mono">{iss.noRm}</span>)
                          </div>
                          <div>
                            Ruangan Tujuan:{' '}
                            <strong className="text-slate-900">{iss.ruanganTujuan}</strong>
                          </div>
                          <div>
                            Suhu Transport:{' '}
                            <strong className="font-mono text-slate-900">
                              {iss.suhuTransport.toFixed(1)} °C
                            </strong>
                          </div>
                          <div>
                            Pengambil / Kurir:{' '}
                            <strong className="text-slate-900">{iss.pengambil}</strong>
                          </div>
                          <div>
                            Petugas UTDRS:{' '}
                            <strong className="text-slate-900">{iss.petugasPengeluaran}</strong>
                          </div>
                          <div>
                            Kondisi Visual:{' '}
                            <strong className="text-slate-900">
                              {iss.kondisiVisual === 'baik' ? 'Baik / Layak' : 'Tidak Layak'}
                            </strong>
                          </div>
                        </div>
                        {iss.catatan && (
                          <p className="text-slate-600 pt-1 border-t border-emerald-200/70">
                            Catatan: {iss.catatan}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Stage 4: Current Status Summary */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-5 py-4 flex items-center gap-3 text-xs text-slate-600">
              <Droplets className="w-4 h-4 text-red-700 shrink-0" />
              <span>
                Status akhir tercatat:{' '}
                <strong className={bagStatusMeta(activeBag.status).colorClass}>
                  {bagStatusMeta(activeBag.status).label}
                </strong>
                {activeBag.lokasiSimpan ? ` di ${activeBag.lokasiSimpan}` : ''}.
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
