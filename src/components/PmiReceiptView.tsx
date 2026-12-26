import { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Copy,
  Download,
  Pencil,
  Plus,
  SearchCode,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BloodBag,
  BloodComponent,
  BloodComponentConfig,
  BloodGroup,
  ImltdResult,
  PmiReceipt,
  Rhesus,
  ShiftType,
} from '../types/bloodBank';
import {
  BLOOD_COMPONENTS,
  BLOOD_GROUPS,
  PMI_SOURCES,
  RHESUS_OPTIONS,
  STORAGE_LOCATIONS,
} from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  addDaysFromDate,
  bagDocIdFromNumber,
  bagStatusMeta,
  clampStr,
  componentLabel,
  exportCsv,
  extractFriendlyError,
  formatShortDate,
  generateDocId,
  generateRefNumber,
  normalizeBagNumber,
  todayIsoDate,
} from '../lib/utils';
import { DateInput } from './DateInput';

interface PmiReceiptViewProps {
  receipts: PmiReceipt[];
  bags: BloodBag[];
  componentConfigs: BloodComponentConfig[];
  uid: string;
  staffName: string;
  canEdit: boolean;
  onTraceBag?: (nomorKantong: string) => void;
  onRefresh: () => Promise<void>;
}

interface DraftBag {
  key: string;
  nomorKantong: string;
  komponen: BloodComponent;
  golonganDarah: BloodGroup;
  rhesus: Rhesus;
  volumeMl: number;
  tanggalAftap: string;
  tanggalExpired: string;
  hasilImltd: ImltdResult;
  lokasiSimpan: string;
}

const CANCEL_REASONS = [
  'Salah input data penerimaan / BAST',
  'Nomor BAST ganda (duplikat)',
  'Pengiriman dibatalkan oleh UTD PMI',
  'Suhu coolbox / kondisi fisik tidak memenuhi syarat',
  'Dokumen skrining IMLTD tidak lengkap',
  'Alasan lain',
];

const SHIFT_LABELS: Record<ShiftType, string> = {
  pagi: 'Pagi',
  sore: 'Sore',
  malam: 'Malam',
};

function detectCurrentShift(): ShiftType {
  const h = new Date().getHours();
  if (h >= 7 && h < 14) return 'pagi';
  if (h >= 14 && h < 21) return 'sore';
  return 'malam';
}

function getComponentDefaults(
  code: BloodComponent,
  configMap: Map<BloodComponent, BloodComponentConfig>
) {
  const cfg = configMap.get(code);
  if (cfg) {
    return {
      defaultVolume: cfg.defaultVolume,
      shelfLifeDays: cfg.shelfLifeDays,
      defaultStorage: cfg.defaultStorage,
    };
  }
  const meta = BLOOD_COMPONENTS.find((c) => c.code === code) || BLOOD_COMPONENTS[0];
  return {
    defaultVolume: meta.defaultVolume,
    shelfLifeDays: meta.defaultShelfDays,
    defaultStorage: meta.defaultStorage,
  };
}

function createEmptyDraftBag(
  configMap: Map<BloodComponent, BloodComponentConfig>,
  komponen: BloodComponent = 'PRC'
): DraftBag {
  const meta = getComponentDefaults(komponen, configMap);
  const aftap = todayIsoDate();
  return {
    key: generateDocId('row'),
    nomorKantong: '',
    komponen,
    golonganDarah: 'O',
    rhesus: '+',
    volumeMl: meta.defaultVolume,
    tanggalAftap: aftap,
    tanggalExpired: addDaysFromDate(aftap, meta.shelfLifeDays),
    hasilImltd: 'non_reaktif',
    lokasiSimpan: meta.defaultStorage,
  };
}

interface GroupSummaryRow {
  komponen: BloodComponent;
  golonganDarah: BloodGroup;
  rhesus: Rhesus;
  total: number;
  nonReaktif: number;
  reaktif: number;
}

function buildGroupSummary(items: DraftBag[]): GroupSummaryRow[] {
  const map = new Map<string, GroupSummaryRow>();
  for (const bag of items) {
    const key = `${bag.komponen}|${bag.golonganDarah}|${bag.rhesus}`;
    const existing = map.get(key);
    if (existing) {
      existing.total += 1;
      if (bag.hasilImltd === 'reaktif') existing.reaktif += 1;
      else existing.nonReaktif += 1;
    } else {
      map.set(key, {
        komponen: bag.komponen,
        golonganDarah: bag.golonganDarah,
        rhesus: bag.rhesus,
        total: 1,
        nonReaktif: bag.hasilImltd === 'reaktif' ? 0 : 1,
        reaktif: bag.hasilImltd === 'reaktif' ? 1 : 0,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const cOrder = a.komponen.localeCompare(b.komponen);
    if (cOrder !== 0) return cOrder;
    const gOrder = a.golonganDarah.localeCompare(b.golonganDarah);
    if (gOrder !== 0) return gOrder;
    return a.rhesus.localeCompare(b.rhesus);
  });
}

export function PmiReceiptView({
  receipts,
  bags,
  componentConfigs,
  uid,
  staffName,
  canEdit,
  onTraceBag,
  onRefresh,
}: PmiReceiptViewProps) {
  const configMap = useMemo(
    () => new Map(componentConfigs.map((c) => [c.code, c])),
    [componentConfigs]
  );

  // New / Append receipt (3-step: input -> confirm -> done) modal state
  const [modalOpen, setModalOpen] = useState(false);
  const receiptPagination = useTablePagination(receipts, 10);
  const [step, setStep] = useState<'input' | 'confirm' | 'done'>('input');
  const [targetReceipt, setTargetReceipt] = useState<PmiReceipt | null>(null);
  const [lastSavedInfo, setLastSavedInfo] = useState<{
    receipt: PmiReceipt;
    addedCount: number;
    totalCount: number;
  } | null>(null);
  const [nomorBast, setNomorBast] = useState(() => generateRefNumber('BAST-PMI'));
  const [kodePermintaanPmi, setKodePermintaanPmi] = useState('');
  const [shift, setShift] = useState<ShiftType>(() => detectCurrentShift());
  const [asalPmi, setAsalPmi] = useState(PMI_SOURCES[0]);
  const [tanggalTerima, setTanggalTerima] = useState(todayIsoDate());
  const [suhuCoolbox, setSuhuCoolbox] = useState('4.0');
  const [petugasPengirim, setPetugasPengirim] = useState('');
  const [petugasPenerima, setPetugasPenerima] = useState(staffName);
  const [catatan, setCatatan] = useState('');
  const [draftBags, setDraftBags] = useState<DraftBag[]>(() => [
    createEmptyDraftBag(new Map()),
  ]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Detail modal state
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(null);

  // Edit receipt modal state
  const [editTarget, setEditTarget] = useState<PmiReceipt | null>(null);
  const [editKodePermintaanPmi, setEditKodePermintaanPmi] = useState('');
  const [editShift, setEditShift] = useState<ShiftType>('pagi');
  const [editAsalPmi, setEditAsalPmi] = useState(PMI_SOURCES[0]);
  const [editTanggalTerima, setEditTanggalTerima] = useState(todayIsoDate());
  const [editSuhuCoolbox, setEditSuhuCoolbox] = useState('4.0');
  const [editPengirim, setEditPengirim] = useState('');
  const [editPenerima, setEditPenerima] = useState('');
  const [editCatatan, setEditCatatan] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Cancel receipt modal state
  const [cancelTarget, setCancelTarget] = useState<PmiReceipt | null>(null);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]);
  const [cancelNotes, setCancelNotes] = useState('');
  const [canceling, setCanceling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const openModal = () => {
    setTargetReceipt(null);
    setLastSavedInfo(null);
    setStep('input');
    setNomorBast(generateRefNumber('BAST-PMI'));
    setKodePermintaanPmi('');
    setShift(detectCurrentShift());
    setAsalPmi(PMI_SOURCES[0]);
    setTanggalTerima(todayIsoDate());
    setSuhuCoolbox('4.0');
    setPetugasPengirim('');
    setPetugasPenerima(staffName);
    setCatatan('');
    setDraftBags([createEmptyDraftBag(configMap, 'PRC')]);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openAddBagsToExistingReceipt = (r: PmiReceipt) => {
    setTargetReceipt(r);
    setLastSavedInfo(null);
    setStep('input');
    setNomorBast(r.nomorBast);
    setKodePermintaanPmi(r.kodePermintaanPmi || '');
    setShift(r.shift || 'pagi');
    setAsalPmi(r.asalPmi);
    setTanggalTerima(r.tanggalTerima);
    setSuhuCoolbox(String(r.suhuCoolbox));
    setPetugasPengirim(r.petugasPengirim);
    setPetugasPenerima(r.petugasPenerima);
    setCatatan(r.catatan);
    setDraftBags([createEmptyDraftBag(configMap, 'PRC')]);
    setErrorMsg(null);
    setSelectedReceiptId(null);
    setModalOpen(true);
  };

  const updateBagRow = (key: string, patch: Partial<DraftBag>) => {
    setDraftBags((prev) =>
      prev.map((b) => {
        if (b.key !== key) return b;
        if (patch.komponen && patch.komponen !== b.komponen) {
          const meta = getComponentDefaults(patch.komponen, configMap);
          const nextAftap = patch.tanggalAftap ?? b.tanggalAftap;
          return {
            ...b,
            ...patch,
            volumeMl: meta.defaultVolume,
            tanggalExpired: addDaysFromDate(nextAftap, meta.shelfLifeDays),
            lokasiSimpan: meta.defaultStorage,
          };
        }
        if (patch.tanggalAftap && patch.tanggalAftap !== b.tanggalAftap) {
          const meta = getComponentDefaults(b.komponen, configMap);
          return {
            ...b,
            ...patch,
            tanggalExpired: addDaysFromDate(patch.tanggalAftap, meta.shelfLifeDays),
          };
        }
        return { ...b, ...patch };
      })
    );
  };

  const duplicateBagRow = (source: DraftBag) => {
    setDraftBags((prev) => [
      ...prev,
      {
        ...source,
        key: generateDocId('row'),
        nomorKantong: '',
      },
    ]);
  };

  const existingBagMap = useMemo(() => {
    const map = new Map<string, BloodBag>();
    for (const b of bags) {
      map.set(normalizeBagNumber(b.nomorKantong), b);
    }
    return map;
  }, [bags]);

  const draftDuplicateErrors = useMemo(() => {
    const errors = new Map<string, string>();
    const counts = new Map<string, number>();
    for (const row of draftBags) {
      const norm = normalizeBagNumber(row.nomorKantong);
      if (!norm) continue;
      counts.set(norm, (counts.get(norm) || 0) + 1);
    }
    for (const row of draftBags) {
      const norm = normalizeBagNumber(row.nomorKantong);
      if (!norm) continue;
      const existing = existingBagMap.get(norm);
      if (existing) {
        errors.set(
          row.key,
          `Nomor ${norm} sudah terdaftar di database (${bagStatusMeta(existing.status).label}). Tidak boleh ganda.`
        );
      } else if ((counts.get(norm) || 0) > 1) {
        errors.set(row.key, `Nomor ${norm} duplikat di daftar penerimaan ini.`);
      }
    }
    return errors;
  }, [draftBags, existingBagMap]);

  const validDraftBags = useMemo(
    () => draftBags.filter((b) => normalizeBagNumber(b.nomorKantong).length > 0),
    [draftBags]
  );

  const draftSummary = useMemo(() => buildGroupSummary(validDraftBags), [validDraftBags]);

  const handleGoToConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!nomorBast.trim()) {
      setErrorMsg('Nomor BAST wajib diisi.');
      return;
    }
    if (!petugasPengirim.trim()) {
      setErrorMsg('Nama petugas pengirim PMI wajib diisi.');
      return;
    }
    const tempVal = Number(suhuCoolbox);
    if (Number.isNaN(tempVal) || tempVal < -40 || tempVal > 40) {
      setErrorMsg('Suhu coolbox harus berupa angka antara -40°C hingga 40°C.');
      return;
    }
    if (validDraftBags.length === 0) {
      setErrorMsg('Tambahkan minimal satu kantong darah dengan nomor kantong yang valid.');
      return;
    }

    if (draftDuplicateErrors.size > 0) {
      const firstMsg = Array.from(draftDuplicateErrors.values())[0];
      setErrorMsg(firstMsg);
      return;
    }

    setStep('confirm');
  };

  const handleConfirmSave = async () => {
    setErrorMsg(null);
    const tempVal = Number(suhuCoolbox);
    setSaving(true);
    const isAppend = Boolean(targetReceipt);
    const receiptId = targetReceipt ? targetReceipt.id : generateDocId('pmi');
    const existingCountForReceipt = targetReceipt
      ? Math.max(
          targetReceipt.jumlahKantong,
          bags.filter((b) => b.receiptId === targetReceipt.id).length
        )
      : 0;
    const nextTotalCount = existingCountForReceipt + validDraftBags.length;

    try {
      if (!isAppend) {
        const receiptBatch = writeBatch(db);
        receiptBatch.set(doc(db, 'pmi_receipts', receiptId), {
          nomorBast: clampStr(nomorBast, 64),
          kodePermintaanPmi: clampStr(kodePermintaanPmi.toUpperCase(), 64),
          shift,
          asalPmi: clampStr(asalPmi, 120),
          tanggalTerima: clampStr(tanggalTerima, 32),
          suhuCoolbox: tempVal,
          petugasPengirim: clampStr(petugasPengirim, 100),
          petugasPenerima: clampStr(petugasPenerima || staffName, 100),
          jumlahKantong: validDraftBags.length,
          status: 'aktif',
          catatan: clampStr(catatan, 500),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await receiptBatch.commit();
      }

      // Write blood bags in safe chunks of 10 so batch limits are never exceeded
      const chunkSize = 10;
      for (let i = 0; i < validDraftBags.length; i += chunkSize) {
        const chunk = validDraftBags.slice(i, i + chunkSize);
        const bagBatch = writeBatch(db);
        for (const bag of chunk) {
          const normalizedNo = normalizeBagNumber(bag.nomorKantong);
          const bagId = bagDocIdFromNumber(normalizedNo);
          const autoStatus = bag.hasilImltd === 'reaktif' ? 'karantina' : 'tersedia';
          const autoLoc =
            bag.hasilImltd === 'reaktif' ? 'Karantina-01' : clampStr(bag.lokasiSimpan, 80);

          bagBatch.set(doc(db, 'blood_bags', bagId), {
            nomorKantong: clampStr(normalizedNo, 64),
            receiptId,
            asalPmi: clampStr(asalPmi, 120),
            komponen: bag.komponen,
            golonganDarah: bag.golonganDarah,
            rhesus: bag.rhesus,
            volumeMl: Math.max(10, Math.min(1000, Math.round(Number(bag.volumeMl) || 250))),
            tanggalAftap: clampStr(bag.tanggalAftap, 32),
            tanggalExpired: clampStr(bag.tanggalExpired, 32),
            hasilImltd: bag.hasilImltd,
            status: autoStatus,
            lokasiSimpan: autoLoc,
            reservedRequestId: '',
            reservedPasien: '',
            issuedIssueId: '',
            catatan:
              bag.hasilImltd === 'reaktif'
                ? 'IMLTD reaktif saat penerimaan — masuk karantina otomatis.'
                : clampStr(catatan, 500),
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await bagBatch.commit();
      }

      if (isAppend && targetReceipt) {
        await updateDoc(doc(db, 'pmi_receipts', receiptId), {
          jumlahKantong: nextTotalCount,
          updatedAt: serverTimestamp(),
        });
      }

      const savedReceiptObj: PmiReceipt = targetReceipt
        ? { ...targetReceipt, jumlahKantong: nextTotalCount }
        : {
            id: receiptId,
            nomorBast: clampStr(nomorBast, 64),
            kodePermintaanPmi: clampStr(kodePermintaanPmi.toUpperCase(), 64),
            shift,
            asalPmi: clampStr(asalPmi, 120),
            tanggalTerima: clampStr(tanggalTerima, 32),
            suhuCoolbox: tempVal,
            petugasPengirim: clampStr(petugasPengirim, 100),
            petugasPenerima: clampStr(petugasPenerima || staffName, 100),
            jumlahKantong: nextTotalCount,
            status: 'aktif',
            catatan: clampStr(catatan, 500),
            createdBy: uid,
          };

      setTargetReceipt(savedReceiptObj);
      setLastSavedInfo({
        receipt: savedReceiptObj,
        addedCount: validDraftBags.length,
        totalCount: nextTotalCount,
      });
      setStep('done');
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'pmi_receipts/blood_bags');
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (r: PmiReceipt) => {
    setEditTarget(r);
    setEditKodePermintaanPmi(r.kodePermintaanPmi || '');
    setEditShift(r.shift || 'pagi');
    setEditAsalPmi(r.asalPmi);
    setEditTanggalTerima(r.tanggalTerima);
    setEditSuhuCoolbox(String(r.suhuCoolbox));
    setEditPengirim(r.petugasPengirim);
    setEditPenerima(r.petugasPenerima);
    setEditCatatan(r.catatan);
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const tempVal = Number(editSuhuCoolbox);
    if (Number.isNaN(tempVal) || tempVal < -40 || tempVal > 40) {
      setEditError('Suhu coolbox harus berupa angka antara -40°C hingga 40°C.');
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      await updateDoc(doc(db, 'pmi_receipts', editTarget.id), {
        kodePermintaanPmi: clampStr(editKodePermintaanPmi.toUpperCase(), 64),
        shift: editShift,
        asalPmi: clampStr(editAsalPmi, 120),
        tanggalTerima: clampStr(editTanggalTerima, 32),
        suhuCoolbox: tempVal,
        petugasPengirim: clampStr(editPengirim, 100),
        petugasPenerima: clampStr(editPenerima || staffName, 100),
        catatan: clampStr(editCatatan, 500),
        updatedAt: serverTimestamp(),
      });
      setEditTarget(null);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `pmi_receipts/${editTarget.id}`);
      } catch (wrapped) {
        setEditError(extractFriendlyError(wrapped));
      }
    } finally {
      setEditSaving(false);
    }
  };

  const openCancelModal = (r: PmiReceipt) => {
    setCancelTarget(r);
    setCancelReason(CANCEL_REASONS[0]);
    setCancelNotes('');
    setCancelError(null);
  };

  const cancelTargetBags = useMemo(
    () => (cancelTarget ? bags.filter((b) => b.receiptId === cancelTarget.id) : []),
    [cancelTarget, bags]
  );

  const cancelBlockers = useMemo(
    () => cancelTargetBags.filter((b) => b.status === 'reserved' || b.status === 'keluar'),
    [cancelTargetBags]
  );

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (cancelBlockers.length > 0) {
      setCancelError(
        `Tidak dapat membatalkan BAST ini karena ${cancelBlockers.length} kantong sudah terpesan atau keluar ke ruangan.`
      );
      return;
    }
    setCanceling(true);
    setCancelError(null);
    const reasonText = [cancelReason, cancelNotes.trim()].filter(Boolean).join(' — ');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'pmi_receipts', cancelTarget.id), {
        status: 'dibatalkan',
        catatan: clampStr(
          `${cancelTarget.catatan ? cancelTarget.catatan + ' | ' : ''}Dibatalkan (${formatShortDate(todayIsoDate())}) oleh ${staffName}: ${reasonText}`,
          500
        ),
        updatedAt: serverTimestamp(),
      });

      const activeBags = cancelTargetBags.filter(
        (b) => b.status !== 'keluar' && b.status !== 'musnah' && b.status !== 'retur_pmi'
      );
      for (const bag of activeBags) {
        batch.update(doc(db, 'blood_bags', bag.id), {
          status: 'retur_pmi',
          reservedRequestId: '',
          reservedPasien: '',
          catatan: clampStr(`Penerimaan ${cancelTarget.nomorBast} dibatalkan: ${reasonText}`, 500),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setCancelTarget(null);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `pmi_receipts/${cancelTarget.id}`);
      } catch (wrapped) {
        setCancelError(extractFriendlyError(wrapped));
      }
    } finally {
      setCanceling(false);
    }
  };

  const handleExport = () => {
    exportCsv(
      `penerimaan-pmi-${todayIsoDate()}.csv`,
      [
        'No. BAST',
        'Kode Permintaan PMI',
        'Shift',
        'Status',
        'Asal UTD PMI',
        'Tgl Terima',
        'Suhu (°C)',
        'Pengirim',
        'Penerima',
        'Jumlah Kantong',
        'Catatan',
      ],
      receipts.map((r) => [
        r.nomorBast,
        r.kodePermintaanPmi || '-',
        r.shift ? SHIFT_LABELS[r.shift] : '-',
        r.status === 'dibatalkan' ? 'Dibatalkan' : 'Aktif',
        r.asalPmi,
        formatShortDate(r.tanggalTerima),
        r.suhuCoolbox,
        r.petugasPengirim,
        r.petugasPenerima,
        r.jumlahKantong,
        r.catatan,
      ])
    );
  };

  const selectedBags = selectedReceiptId
    ? bags.filter((b) => b.receiptId === selectedReceiptId)
    : [];
  const selectedReceipt = receipts.find((r) => r.id === selectedReceiptId) || null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Pencatatan Berita Acara Serah Terima (BAST) dari UTD PMI dengan input seluruh kantong
          sesuai komponen dan golongan darah, lalu konfirmasi sebelum disimpan ke stok.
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
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Catat Penerimaan PMI
            </button>
          )}
        </div>
      </div>

      {/* Receipts table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {receipts.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-slate-500">
            Belum ada riwayat penerimaan darah dari PMI.
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={receiptPagination.limit}
              onLimitChange={receiptPagination.setLimit}
              totalItems={receiptPagination.totalItems}
              startIndex={receiptPagination.startIndex}
              endIndex={receiptPagination.endIndex}
              page={receiptPagination.page}
              totalPages={receiptPagination.totalPages}
              onPageChange={receiptPagination.setPage}
              label="penerimaan"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium">No. BAST</th>
                  <th className="py-3 px-3 text-left font-medium">Kode Permintaan PMI</th>
                  <th className="py-3 px-3 text-left font-medium">Asal UTD PMI</th>
                  <th className="py-3 px-3 text-left font-medium">Tgl Terima</th>
                  <th className="py-3 px-3 text-left font-medium">Shift</th>
                  <th className="py-3 px-3 text-right font-medium">Suhu Coolbox</th>
                  <th className="py-3 px-3 text-left font-medium">Pengirim / Penerima</th>
                  <th className="py-3 px-3 text-right font-medium">Kantong</th>
                  <th className="py-3 px-3 text-left font-medium">Status</th>
                  <th className="py-3 px-4 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {receiptPagination.visibleItems.map((r) => {
                  const tempOk = r.suhuCoolbox >= 2 && r.suhuCoolbox <= 6;
                  const isCanceled = r.status === 'dibatalkan';
                  return (
                    <tr key={r.id} className={`hover:bg-slate-50 ${isCanceled ? 'opacity-70' : ''}`}>
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        <span className={isCanceled ? 'line-through text-slate-500' : ''}>
                          {r.nomorBast}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {r.kodePermintaanPmi || '-'}
                      </td>
                      <td className="py-3 px-3 text-slate-800">{r.asalPmi}</td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatShortDate(r.tanggalTerima)}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                        {r.shift ? SHIFT_LABELS[r.shift] : '-'}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          tempOk ? 'text-emerald-700' : 'text-amber-700 font-medium'
                        }`}
                      >
                        {r.suhuCoolbox.toFixed(1)} °C
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        <div>{r.petugasPengirim}</div>
                        <div className="text-slate-400">Diterima: {r.petugasPenerima}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {r.jumlahKantong}
                      </td>
                      <td className="py-3 px-3 text-xs whitespace-nowrap">
                        <span className={isCanceled ? 'text-red-700 font-medium' : 'text-emerald-700'}>
                          {isCanceled ? 'Dibatalkan' : 'Aktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedReceiptId(r.id)}
                            className="text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline cursor-pointer"
                          >
                            Lihat
                          </button>
                          {canEdit && !isCanceled && (
                            <>
                              <button
                                type="button"
                                onClick={() => openAddBagsToExistingReceipt(r)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 border border-red-200 bg-red-50 hover:bg-red-100 rounded-md cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                Tambah Kantong
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(r)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => openCancelModal(r)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                              >
                                <Ban className="w-3 h-3" />
                                Batal
                              </button>
                            </>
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

      {/* Detail drawer modal */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[85vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Rincian Penerimaan {selectedReceipt.nomorBast}
                  {selectedReceipt.status === 'dibatalkan' ? ' (Dibatalkan)' : ''}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedReceipt.asalPmi} · {formatShortDate(selectedReceipt.tanggalTerima)} ·
                  Shift {selectedReceipt.shift ? SHIFT_LABELS[selectedReceipt.shift] : '-'} ·
                  Kode PMI: {selectedReceipt.kodePermintaanPmi || '-'} · Coolbox{' '}
                  {selectedReceipt.suhuCoolbox.toFixed(1)}°C
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canEdit && selectedReceipt.status !== 'dibatalkan' && (
                  <button
                    type="button"
                    onClick={() => openAddBagsToExistingReceipt(selectedReceipt)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Kantong
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedReceiptId(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto p-6">
              {selectedReceipt.catatan && (
                <p className="text-xs text-slate-600 mb-4 pb-4 border-b border-slate-100">
                  Catatan: {selectedReceipt.catatan}
                </p>
              )}
              <table className="w-full text-sm">
                <thead className="text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 text-left font-medium">No. Kantong</th>
                    <th className="py-2 text-left font-medium">Komponen</th>
                    <th className="py-2 px-3 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">Gol/Rh</th>
                    <th className="py-2 text-left font-medium">Kedaluwarsa</th>
                    <th className="py-2 text-left font-medium">IMLTD</th>
                    <th className="py-2 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedBags.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 font-mono text-slate-900">
                        {onTraceBag ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedReceiptId(null);
                              onTraceBag(b.nomorKantong);
                            }}
                            className="inline-flex items-center gap-1.5 text-red-700 hover:underline cursor-pointer"
                          >
                            {b.nomorKantong}
                            <SearchCode className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          b.nomorKantong
                        )}
                      </td>
                      <td className="py-2.5 text-slate-700">{componentLabel(b.komponen)}</td>
                      <td className="py-2.5 px-3 font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                        {b.golonganDarah}
                        {b.rhesus}
                      </td>
                      <td className="py-2.5 font-mono tabular-nums text-slate-600">
                        {formatShortDate(b.tanggalExpired)}
                      </td>
                      <td className="py-2.5 text-xs">
                        <span
                          className={
                            b.hasilImltd === 'reaktif'
                              ? 'text-red-700 font-semibold'
                              : 'text-slate-600'
                          }
                        >
                          {b.hasilImltd === 'reaktif' ? 'Reaktif' : 'Non-Reaktif'}
                        </span>
                      </td>
                      <td className="py-2.5 text-right text-xs text-slate-700 capitalize">
                        {b.status.replace('_', ' ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit PMI Receipt */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Edit Penerimaan PMI</h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5">{editTarget.nomorBast}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              {editError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {editError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Asal UTD PMI *
                </label>
                <select
                  value={editAsalPmi}
                  onChange={(e) => setEditAsalPmi(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {PMI_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kode Permintaan PMI
                  </label>
                  <input
                    maxLength={64}
                    value={editKodePermintaanPmi}
                    onChange={(e) => setEditKodePermintaanPmi(e.target.value.toUpperCase())}
                    placeholder="Contoh: REQ-PMI-001"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Shift *</label>
                  <select
                    value={editShift}
                    onChange={(e) => setEditShift(e.target.value as ShiftType)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="pagi">Pagi (07:00–14:00)</option>
                    <option value="sore">Sore (14:00–21:00)</option>
                    <option value="malam">Malam (21:00–07:00)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Terima *
                  </label>
                  <DateInput
                    required
                    value={editTanggalTerima}
                    onChange={setEditTanggalTerima}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Suhu Coolbox (°C) *
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={editSuhuCoolbox}
                    onChange={(e) => setEditSuhuCoolbox(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Petugas Pengirim *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={editPengirim}
                    onChange={(e) => setEditPengirim(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Petugas Penerima *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={editPenerima}
                    onChange={(e) => setEditPenerima(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={editCatatan}
                  onChange={(e) => setEditCatatan(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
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

      {/* Modal: Cancel PMI Receipt */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Ban className="w-4 h-4 text-red-700" />
                <h3 className="text-base font-semibold text-slate-900">Batal Penerimaan PMI</h3>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmCancel} className="p-6 space-y-4">
              {cancelError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {cancelError}
                </div>
              )}

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
                <div>
                  No. BAST:{' '}
                  <strong className="font-mono text-slate-900">{cancelTarget.nomorBast}</strong>
                </div>
                <div>
                  Asal: <strong className="text-slate-900">{cancelTarget.asalPmi}</strong>
                </div>
                <div>
                  Jumlah kantong terdaftar:{' '}
                  <strong className="font-mono text-slate-900">{cancelTargetBags.length}</strong>{' '}
                  kantong
                </div>
              </div>

              {cancelBlockers.length > 0 ? (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <span>
                    BAST ini tidak dapat dibatalkan karena{' '}
                    <strong>{cancelBlockers.length} kantong</strong> sudah berstatus Terpesan atau
                    Keluar. Batalkan crossmatch terkait terlebih dahulu sebelum membatalkan
                    penerimaan.
                  </span>
                </div>
              ) : (
                <>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Seluruh kantong aktif pada BAST ini akan otomatis diubah statusnya menjadi{' '}
                    <strong>Retur PMI</strong> dan tidak lagi muncul sebagai stok tersedia.
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Alasan Pembatalan *
                    </label>
                    <select
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {CANCEL_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Catatan Tambahan
                    </label>
                    <textarea
                      rows={2}
                      maxLength={250}
                      value={cancelNotes}
                      onChange={(e) => setCancelNotes(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
                {cancelBlockers.length === 0 && (
                  <button
                    type="submit"
                    disabled={canceling}
                    className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    {canceling ? 'Membatalkan...' : 'Konfirmasi Batalkan'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Record new PMI Receipt (2-Step: Input -> Confirmation) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {step === 'done'
                    ? 'Penerimaan Darah Berhasil Disimpan'
                    : step === 'confirm'
                      ? 'Konfirmasi Penerimaan Stok Darah'
                      : targetReceipt
                        ? `Tambah Kantong ke ${targetReceipt.nomorBast}`
                        : 'Catat Penerimaan Stok Darah dari PMI'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {step === 'done'
                    ? 'Anda dapat langsung menambahkan kantong atau komponen lain pada nomor BAST/dropping yang sama.'
                    : step === 'confirm'
                      ? 'Langkah 2 dari 2 · Periksa rekapitulasi jumlah per komponen & golongan sebelum menyimpan'
                      : targetReceipt
                        ? 'Menambahkan kantong atau komponen lain ke nomor BAST/dropping yang sama'
                        : 'Langkah 1 dari 2 · Lengkapi BAST dan seluruh kantong sesuai komponen & golongan darah'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {step === 'done' && lastSavedInfo ? (
              <div className="p-8 space-y-6 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="text-lg font-semibold text-slate-900">
                    {lastSavedInfo.addedCount} kantong berhasil masuk ke stok
                  </h4>
                  <p className="text-sm text-slate-600">
                    BAST <strong className="font-mono text-slate-900">{lastSavedInfo.receipt.nomorBast}</strong> ·{' '}
                    {lastSavedInfo.receipt.asalPmi}
                  </p>
                  <p className="text-xs text-slate-500 font-mono">
                    Total kantong terdaftar pada BAST ini: {lastSavedInfo.totalCount} kantong
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => openAddBagsToExistingReceipt(lastSavedInfo.receipt)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer w-full sm:w-auto"
                  >
                    <Plus className="w-4 h-4" />
                    Tambah Kantong / Komponen Lain (BAST Sama)
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer w-full sm:w-auto"
                  >
                    Selesai &amp; Tutup
                  </button>
                </div>
              </div>
            ) : step === 'input' ? (
              <form onSubmit={handleGoToConfirm} className="overflow-y-auto p-6 space-y-6">
                {errorMsg && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {errorMsg}
                  </div>
                )}

                {targetReceipt && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Menambahkan ke BAST{' '}
                      <strong className="font-mono text-slate-900">
                        {targetReceipt.nomorBast}
                      </strong>{' '}
                      ({targetReceipt.asalPmi} · {formatShortDate(targetReceipt.tanggalTerima)})
                    </span>
                    <span className="font-mono text-slate-500">
                      Saat ini: {targetReceipt.jumlahKantong} kantong
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nomor BAST *
                    </label>
                    <input
                      required
                      disabled={Boolean(targetReceipt)}
                      maxLength={64}
                      value={nomorBast}
                      onChange={(e) => setNomorBast(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Kode Permintaan PMI
                    </label>
                    <input
                      disabled={Boolean(targetReceipt)}
                      maxLength={64}
                      value={kodePermintaanPmi}
                      onChange={(e) => setKodePermintaanPmi(e.target.value.toUpperCase())}
                      placeholder="Contoh: REQ-PMI-001"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Shift *</label>
                    <select
                      disabled={Boolean(targetReceipt)}
                      value={shift}
                      onChange={(e) => setShift(e.target.value as ShiftType)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-600"
                    >
                      <option value="pagi">Pagi (07:00–14:00)</option>
                      <option value="sore">Sore (14:00–21:00)</option>
                      <option value="malam">Malam (21:00–07:00)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Asal UTD PMI *
                    </label>
                    <select
                      disabled={Boolean(targetReceipt)}
                      value={asalPmi}
                      onChange={(e) => setAsalPmi(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-600"
                    >
                      {PMI_SOURCES.map((src) => (
                        <option key={src} value={src}>
                          {src}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tanggal Terima *
                    </label>
                    <DateInput
                      required
                      disabled={Boolean(targetReceipt)}
                      value={tanggalTerima}
                      onChange={setTanggalTerima}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Suhu Coolbox (°C) *
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      required
                      disabled={Boolean(targetReceipt)}
                      value={suhuCoolbox}
                      onChange={(e) => setSuhuCoolbox(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Petugas Pengirim PMI *
                    </label>
                    <input
                      required
                      disabled={Boolean(targetReceipt)}
                      maxLength={100}
                      value={petugasPengirim}
                      onChange={(e) => setPetugasPengirim(e.target.value)}
                      placeholder="Nama kurir / petugas PMI"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Petugas Penerima UTDRS *
                    </label>
                    <input
                      required
                      disabled={Boolean(targetReceipt)}
                      maxLength={100}
                      value={petugasPenerima}
                      onChange={(e) => setPetugasPenerima(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                  <input
                    disabled={Boolean(targetReceipt)}
                    maxLength={500}
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="Kondisi segel coolbox, kelengkapan dokumen IMLTD, dll."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
                  />
                </div>

                {/* Dynamic Blood Bag Rows */}
                <div className="border-t border-slate-200 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        Daftar Kantong Darah ({draftBags.length})
                      </h4>
                      <p className="text-xs text-slate-500">
                        Gunakan tombol Duplikat untuk mempercepat input kantong dengan komponen &amp;
                        golongan yang sama.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftBags((prev) => [...prev, createEmptyDraftBag(configMap, 'PRC')])
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tambah Baris Kantong
                    </button>
                  </div>

                  <div className="space-y-3">
                    {draftBags.map((row, idx) => (
                      <div
                        key={row.key}
                        className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3"
                      >
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-medium text-slate-700">
                            Kantong #{idx + 1} · {componentLabel(row.komponen)} {row.golonganDarah}
                            {row.rhesus}
                          </span>
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => duplicateBagRow(row)}
                              className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              Duplikat
                            </button>
                            {draftBags.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftBags((prev) =>
                                    prev.filter((item) => item.key !== row.key)
                                  )
                                }
                                className="inline-flex items-center gap-1 text-red-700 hover:underline cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Hapus
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div className="col-span-2">
                            <label className="block text-[11px] text-slate-500 mb-1">
                              No. Kantong (Unik) *
                            </label>
                            <input
                              required
                              maxLength={64}
                              value={row.nomorKantong}
                              onChange={(e) =>
                                updateBagRow(row.key, {
                                  nomorKantong: e.target.value.toUpperCase(),
                                })
                              }
                              onBlur={(e) =>
                                updateBagRow(row.key, {
                                  nomorKantong: normalizeBagNumber(e.target.value),
                                })
                              }
                              placeholder="JKT-2612-XXXXX"
                              className={`w-full px-2.5 py-1.5 text-xs font-mono bg-white border rounded-md ${
                                draftDuplicateErrors.has(row.key)
                                  ? 'border-red-500 text-red-800 focus:outline-none focus:ring-2 focus:ring-red-200'
                                  : 'border-slate-200'
                              }`}
                            />
                            {draftDuplicateErrors.has(row.key) && (
                              <p className="text-[11px] text-red-700 mt-1 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>{draftDuplicateErrors.get(row.key)}</span>
                              </p>
                            )}
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">
                              Komponen
                            </label>
                            <select
                              value={row.komponen}
                              onChange={(e) =>
                                updateBagRow(row.key, {
                                  komponen: e.target.value as BloodComponent,
                                })
                              }
                              className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                            >
                              {BLOOD_COMPONENTS.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.shortLabel}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">
                              Gol / Rh
                            </label>
                            <div className="flex gap-1">
                              <select
                                value={row.golonganDarah}
                                onChange={(e) =>
                                  updateBagRow(row.key, {
                                    golonganDarah: e.target.value as BloodGroup,
                                  })
                                }
                                className="w-full px-1.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                              >
                                {BLOOD_GROUPS.map((g) => (
                                  <option key={g} value={g}>
                                    {g}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={row.rhesus}
                                onChange={(e) =>
                                  updateBagRow(row.key, { rhesus: e.target.value as Rhesus })
                                }
                                className="w-12 px-1.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                              >
                                {RHESUS_OPTIONS.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">
                              Vol (mL)
                            </label>
                            <input
                              type="number"
                              min={10}
                              max={1000}
                              value={row.volumeMl}
                              onChange={(e) =>
                                updateBagRow(row.key, { volumeMl: Number(e.target.value) })
                              }
                              className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">
                              Tgl Aftap
                            </label>
                            <DateInput
                              compact
                              value={row.tanggalAftap}
                              onChange={(nextAftap) =>
                                updateBagRow(row.key, { tanggalAftap: nextAftap })
                              }
                              className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">
                              Kedaluwarsa
                            </label>
                            <DateInput
                              compact
                              value={row.tanggalExpired}
                              onChange={(nextExp) =>
                                updateBagRow(row.key, { tanggalExpired: nextExp })
                              }
                              className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md"
                            />
                            <p className="text-[10px] text-slate-500 mt-0.5 font-mono">
                              Otomatis +{getComponentDefaults(row.komponen, configMap).shelfLifeDays} hr
                            </p>
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">IMLTD</label>
                            <select
                              value={row.hasilImltd}
                              onChange={(e) =>
                                updateBagRow(row.key, {
                                  hasilImltd: e.target.value as ImltdResult,
                                })
                              }
                              className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                            >
                              <option value="non_reaktif">Non-Reaktif</option>
                              <option value="reaktif">Reaktif</option>
                            </select>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-500 shrink-0">
                            Lokasi Simpan:
                          </span>
                          <select
                            value={
                              row.hasilImltd === 'reaktif' ? 'Karantina-01' : row.lokasiSimpan
                            }
                            disabled={row.hasilImltd === 'reaktif'}
                            onChange={(e) =>
                              updateBagRow(row.key, { lokasiSimpan: e.target.value })
                            }
                            className="px-2 py-1 text-xs bg-white border border-slate-200 rounded-md disabled:bg-slate-100"
                          >
                            {STORAGE_LOCATIONS.map((loc) => (
                              <option key={loc} value={loc}>
                                {loc}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Live summary preview */}
                {draftSummary.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs text-slate-700">
                    <span className="font-semibold text-slate-900 mr-2">
                      Ringkasan sementara ({validDraftBags.length} kantong):
                    </span>
                    {draftSummary.map((s, i) => (
                      <span key={`${s.komponen}-${s.golonganDarah}-${s.rhesus}`}>
                        {i > 0 && ' · '}
                        {componentLabel(s.komponen)} {s.golonganDarah}
                        {s.rhesus}{' '}
                        <strong className="font-mono text-slate-900">{s.total}</strong>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={draftDuplicateErrors.size > 0}
                    className="px-5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    Lanjut ke Konfirmasi ({validDraftBags.length} Kantong)
                  </button>
                </div>
              </form>
            ) : (
              /* Step 2: Review & Confirm */
              <div className="overflow-y-auto p-6 space-y-5">
                {errorMsg && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {errorMsg}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                  <div>
                    <span className="text-slate-500 block">Nomor BAST</span>
                    <strong className="font-mono text-slate-900 text-sm">{nomorBast}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Kode Permintaan PMI</span>
                    <strong className="font-mono text-slate-900">
                      {kodePermintaanPmi || '-'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Shift</span>
                    <strong className="text-slate-900">{SHIFT_LABELS[shift]}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Asal UTD PMI</span>
                    <strong className="text-slate-900">{asalPmi}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Tanggal Terima</span>
                    <strong className="font-mono text-slate-900">
                      {formatShortDate(tanggalTerima)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Suhu Coolbox</span>
                    <strong className="font-mono text-slate-900">
                      {Number(suhuCoolbox).toFixed(1)} °C
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Pengirim / Penerima</span>
                    <strong className="text-slate-900">
                      {petugasPengirim} / {petugasPenerima || staffName}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Total Kantong</span>
                    <strong className="font-mono text-red-700 text-sm">
                      {validDraftBags.length} kantong
                    </strong>
                  </div>
                </div>

                {/* Rekapitulasi per Komponen & Golongan */}
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 mb-2">
                    Rekapitulasi per Komponen &amp; Golongan Darah
                  </h4>
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-4 text-left font-medium">Komponen</th>
                          <th className="py-2.5 px-3 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">Gol/Rh</th>
                          <th className="py-2.5 px-3 text-right font-medium">
                            Tersedia (Non-Reaktif)
                          </th>
                          <th className="py-2.5 px-3 text-right font-medium">
                            Karantina (Reaktif)
                          </th>
                          <th className="py-2.5 px-4 text-right font-semibold text-slate-700">
                            Subtotal
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {draftSummary.map((row) => (
                          <tr key={`${row.komponen}-${row.golonganDarah}-${row.rhesus}`}>
                            <td className="py-2.5 px-4 font-medium text-slate-900">
                              {componentLabel(row.komponen)}
                            </td>
                            <td className="py-2.5 px-3 font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                              {row.golonganDarah}
                              {row.rhesus}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                              {row.nonReaktif}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                                row.reaktif > 0 ? 'text-red-700 font-semibold' : 'text-slate-400'
                              }`}
                            >
                              {row.reaktif}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {row.total}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Full bag list preview */}
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 mb-2">
                    Daftar Lengkap Kantong yang Akan Disimpan
                  </h4>
                  <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-56 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2 px-3 text-left font-medium">#</th>
                          <th className="py-2 px-3 text-left font-medium">No. Kantong</th>
                          <th className="py-2 px-3 text-left font-medium">Komponen</th>
                          <th className="py-2 px-3 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">Gol/Rh</th>
                          <th className="py-2 px-3 text-right font-medium">Vol</th>
                          <th className="py-2 px-3 text-left font-medium">Kedaluwarsa</th>
                          <th className="py-2 px-3 text-left font-medium">IMLTD</th>
                          <th className="py-2 px-3 text-left font-medium">Status Masuk</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {validDraftBags.map((b, i) => (
                          <tr key={b.key}>
                            <td className="py-2 px-3 font-mono text-slate-400">{i + 1}</td>
                            <td className="py-2 px-3 font-mono text-slate-900 font-medium">
                              {b.nomorKantong}
                            </td>
                            <td className="py-2 px-3 text-slate-700">
                              {componentLabel(b.komponen)}
                            </td>
                            <td className="py-2 px-3 font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                              {b.golonganDarah}
                              {b.rhesus}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                              {b.volumeMl} mL
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                              {formatShortDate(b.tanggalExpired)}
                            </td>
                            <td
                              className={`py-2 px-3 ${
                                b.hasilImltd === 'reaktif'
                                  ? 'text-red-700 font-semibold'
                                  : 'text-slate-600'
                              }`}
                            >
                              {b.hasilImltd === 'reaktif' ? 'Reaktif' : 'Non-Reaktif'}
                            </td>
                            <td
                              className={`py-2 px-3 font-medium ${
                                b.hasilImltd === 'reaktif'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {b.hasilImltd === 'reaktif' ? 'Karantina' : 'Tersedia'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setStep('input')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Kembali &amp; Ubah
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmSave}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {saving
                      ? 'Menyimpan ke Stok...'
                      : `Konfirmasi & Simpan (${validDraftBags.length} Kantong)`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
