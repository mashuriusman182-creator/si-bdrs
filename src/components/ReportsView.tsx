import { useEffect, useMemo, useState } from 'react';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Download,
  FileBarChart2,
  FlaskConical,
  PackagePlus,
  Plus,
  Printer,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  BLOOD_COMPONENTS,
  BLOOD_GROUPS,
  PMI_SOURCES,
  REACTION_TYPE_LABELS,
  REFERRAL_TYPE_LABELS,
  RHESUS_OPTIONS,
  type BloodBag,
  type BloodCancellation,
  type BloodComponent,
  type BloodGroup,
  type BloodIssue,
  type BloodRequest,
  type CrossmatchRecord,
  type PmiReceipt,
  type PmiReferral,
  type ReactionSeverity,
  type ReactionStatus,
  type ReactionType,
  type ReferralStatus,
  type ReferralType,
  type Rhesus,
  type TransfusionReaction,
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
import { buildDroppingBagRows, DroppingCharts } from './DroppingCharts';
import { DateInput } from './DateInput';

interface ReportsViewProps {
  receipts: PmiReceipt[];
  bags: BloodBag[];
  requests: BloodRequest[];
  crossmatches: CrossmatchRecord[];
  issues: BloodIssue[];
  cancellations: BloodCancellation[];
  referrals: PmiReferral[];
  reactions: TransfusionReaction[];
  wardNames: string[];
  uid: string;
  staffName: string;
  canEdit: boolean;
  isAdmin: boolean;
  requestedSubTab?: 'harian' | 'dropping' | 'reaksi' | 'rujukan' | null;
  onClearRequestedSubTab?: () => void;
  onRefresh: () => Promise<void>;
}

function getShiftFromTime(jam?: string): 'pagi' | 'sore' | 'malam' | 'tanpa_jam' {
  if (!jam || !/^\d{1,2}:\d{2}/.test(jam.trim())) return 'tanpa_jam';
  const hour = Number.parseInt(jam.trim().split(':')[0], 10);
  if (Number.isNaN(hour)) return 'tanpa_jam';
  if (hour >= 7 && hour < 14) return 'pagi';
  if (hour >= 14 && hour < 21) return 'sore';
  return 'malam';
}

function inDateRange(dateStr: string | undefined, from: string, to: string): boolean {
  if (!dateStr) return false;
  const d = dateStr.slice(0, 10);
  return d >= from && d <= to;
}

export function ReportsView({
  receipts,
  bags,
  requests,
  crossmatches,
  issues,
  cancellations,
  referrals,
  reactions,
  wardNames,
  uid,
  staffName,
  canEdit,
  isAdmin,
  requestedSubTab,
  onClearRequestedSubTab,
  onRefresh,
}: ReportsViewProps) {
  const today = todayIsoDate();
  const [subTab, setSubTab] = useState<'harian' | 'dropping' | 'reaksi' | 'rujukan'>('harian');
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(today);

  // ---- Dropping report filter state ----
  const [dropFrom, setDropFrom] = useState('');
  const [dropTo, setDropTo] = useState('');
  const [dropKomponen, setDropKomponen] = useState<BloodComponent | 'semua'>('semua');
  const [dropGolongan, setDropGolongan] = useState<BloodGroup | 'semua'>('semua');

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
      onClearRequestedSubTab?.();
    }
  }, [requestedSubTab, onClearRequestedSubTab]);

  // ---- Reaction modal state ----
  const [rxModalOpen, setRxModalOpen] = useState(false);
  const [rxEditing, setRxEditing] = useState<TransfusionReaction | null>(null);
  const [rxIssuePick, setRxIssuePick] = useState('');
  const [rxTanggal, setRxTanggal] = useState(today);
  const [rxJam, setRxJam] = useState(nowTimeHHMM());
  const [rxNoRm, setRxNoRm] = useState('');
  const [rxNama, setRxNama] = useState('');
  const [rxTanggalLahir, setRxTanggalLahir] = useState('');
  const [rxNomorFormulir, setRxNomorFormulir] = useState('');
  const [rxRuangan, setRxRuangan] = useState(wardNames[0] || '');
  const [rxNoKantong, setRxNoKantong] = useState('');
  const [rxKomponen, setRxKomponen] = useState<BloodComponent | ''>('PRC');
  const [rxGol, setRxGol] = useState<BloodGroup | 'BELUM' | ''>('O');
  const [rxRh, setRxRh] = useState<Rhesus | 'BELUM' | ''>('+');
  const [rxJenis, setRxJenis] = useState<ReactionType>('alergi');
  const [rxDerajat, setRxDerajat] = useState<ReactionSeverity>('ringan');
  const [rxGejala, setRxGejala] = useState('');
  const [rxTindakan, setRxTindakan] = useState('');
  const [rxStatus, setRxStatus] = useState<ReactionStatus>('dilaporkan');
  const [rxHasil, setRxHasil] = useState('');
  const [rxCatatan, setRxCatatan] = useState('');
  const [rxSaving, setRxSaving] = useState(false);
  const [rxError, setRxError] = useState<string | null>(null);
  const [rxDeleteTarget, setRxDeleteTarget] = useState<TransfusionReaction | null>(null);

  // ---- PMI Referral modal state ----
  const [refModalOpen, setRefModalOpen] = useState(false);
  const [refEditing, setRefEditing] = useState<PmiReferral | null>(null);
  const [refXmPick, setRefXmPick] = useState('');
  const [refTanggal, setRefTanggal] = useState(today);
  const [refJam, setRefJam] = useState(nowTimeHHMM());
  const [refTujuan, setRefTujuan] = useState(PMI_SOURCES[0]);
  const [refNoRm, setRefNoRm] = useState('');
  const [refNama, setRefNama] = useState('');
  const [refGol, setRefGol] = useState<BloodGroup | 'BELUM'>('O');
  const [refRh, setRefRh] = useState<Rhesus | 'BELUM'>('+');
  const [refNoKantong, setRefNoKantong] = useState('');
  const [refCrossId, setRefCrossId] = useState('');
  const [refJenis, setRefJenis] = useState<ReferralType>('incompatible');
  const [refStatus, setRefStatus] = useState<ReferralStatus>('dikirim');
  const [refTanggalHasil, setRefTanggalHasil] = useState('');
  const [refHasil, setRefHasil] = useState('');
  const [refCatatan, setRefCatatan] = useState('');
  const [refSaving, setRefSaving] = useState(false);
  const [refError, setRefError] = useState<string | null>(null);
  const [refDeleteTarget, setRefDeleteTarget] = useState<PmiReferral | null>(null);

  const [notice, setNotice] = useState<string | null>(null);

  // ---- Filtered Daily / Period Report Data ----
  const reportData = useMemo(() => {
    const fFrom = dateFrom <= dateTo ? dateFrom : dateTo;
    const fTo = dateFrom <= dateTo ? dateTo : dateFrom;

    const reqRows = requests.filter((r) => inDateRange(r.tanggalPermintaan, fFrom, fTo));
    const shiftCounts = { pagi: 0, sore: 0, malam: 0, tanpa_jam: 0 };
    const shiftBags = { pagi: 0, sore: 0, malam: 0, tanpa_jam: 0 };
    for (const r of reqRows) {
      const sh = getShiftFromTime(r.jamPermintaan);
      shiftCounts[sh] += 1;
      shiftBags[sh] += r.jumlahDiminta;
    }

    const issueRows = issues.filter((i) => inDateRange(i.tanggalKeluar, fFrom, fTo));
    const usageByComp = new Map<string, number>();
    const usageByGol = new Map<string, number>();
    for (const i of issueRows) {
      const ck = componentLabel(i.komponen);
      usageByComp.set(ck, (usageByComp.get(ck) || 0) + 1);
      const gk = `${i.golonganDarah}${i.rhesus}`;
      usageByGol.set(gk, (usageByGol.get(gk) || 0) + 1);
    }

    const cancelRows = cancellations.filter((c) => inDateRange(c.tanggalBatal, fFrom, fTo));
    const receiptRows = receipts.filter(
      (r) => r.status !== 'dibatalkan' && inDateRange(r.tanggalTerima, fFrom, fTo)
    );
    const totalBagsReceived = receiptRows.reduce((acc, r) => acc + r.jumlahKantong, 0);

    const damagedOrExpiredBags = bags.filter((b) => {
      const isMarked = b.status === 'musnah' || b.status === 'kedaluwarsa';
      const isExpiredNow =
        b.status !== 'keluar' && b.status !== 'retur_pmi' && daysUntil(b.tanggalExpired) < 0;
      if (isMarked) {
        return inDateRange(b.tanggalExpired, fFrom, fTo) || fFrom === today;
      }
      return isExpiredNow;
    });
    const badConditionIssues = issueRows.filter((i) => i.kondisiVisual === 'tidak_layak');

    const returBags = bags.filter((b) => b.status === 'retur_pmi');

    const incompatibleXms = crossmatches.filter(
      (x) => x.hasil === 'tidak_cocok' && inDateRange(x.tanggalUji, fFrom, fTo)
    );

    const referralRows = referrals.filter((r) => inDateRange(r.tanggalRujukan, fFrom, fTo));
    const reactionRows = reactions.filter((r) => inDateRange(r.tanggalKejadian, fFrom, fTo));
    const droppingRows = buildDroppingBagRows(bags, receipts, { dateFrom: fFrom, dateTo: fTo });

    return {
      fFrom,
      fTo,
      reqRows,
      shiftCounts,
      shiftBags,
      issueRows,
      usageByComp: Array.from(usageByComp.entries()).sort((a, b) => b[1] - a[1]),
      usageByGol: Array.from(usageByGol.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      cancelRows,
      receiptRows,
      droppingRows,
      totalBagsReceived,
      damagedOrExpiredBags,
      badConditionIssues,
      returBags,
      incompatibleXms,
      referralRows,
      reactionRows,
    };
  }, [
    dateFrom,
    dateTo,
    today,
    requests,
    issues,
    cancellations,
    receipts,
    bags,
    crossmatches,
    referrals,
    reactions,
  ]);

  // ---- Filtered Dropping Report Data ----
  const droppingData = useMemo(() => {
    const rows = buildDroppingBagRows(bags, receipts, {
      dateFrom: dropFrom || undefined,
      dateTo: dropTo || undefined,
      komponen: dropKomponen,
      golongan: dropGolongan,
    });
    const bastSet = new Set<string>();
    const compCount = new Map<string, number>();
    const golCount = new Map<string, number>();
    for (const r of rows) {
      bastSet.add(r.nomorBast);
      const ck = componentLabel(r.bag.komponen);
      compCount.set(ck, (compCount.get(ck) || 0) + 1);
      const gk = `${r.bag.golonganDarah}`;
      golCount.set(gk, (golCount.get(gk) || 0) + 1);
    }
    const topComp = Array.from(compCount.entries()).sort((a, b) => b[1] - a[1])[0] || null;
    const topGol = Array.from(golCount.entries()).sort((a, b) => b[1] - a[1])[0] || null;
    const hasFilter =
      Boolean(dropFrom) ||
      Boolean(dropTo) ||
      dropKomponen !== 'semua' ||
      dropGolongan !== 'semua';

    return {
      rows,
      uniqueBastCount: bastSet.size,
      topComp,
      topGol,
      hasFilter,
    };
  }, [bags, receipts, dropFrom, dropTo, dropKomponen, dropGolongan]);

  const handleExportDroppingCsv = () => {
    exportCsv(
      `laporan-dropping-${dropFrom || 'semua'}-sd-${dropTo || 'semua'}.csv`,
      [
        'Tanggal Terima',
        'Shift',
        'No. BAST',
        'Kode Permintaan PMI',
        'Asal PMI',
        'No. Kantong',
        'Komponen',
        'Golongan',
        'Rhesus',
        'Volume (ml)',
        'Tanggal Aftap',
        'Tanggal Expired',
        'Status Kantong',
      ],
      droppingData.rows.map((r) => [
        formatShortDate(r.tanggalTerima),
        r.receipt.shift ? r.receipt.shift.toUpperCase() : '-',
        r.nomorBast,
        r.receipt.kodePermintaanPmi || '-',
        r.bag.asalPmi,
        r.bag.nomorKantong,
        componentLabel(r.bag.komponen),
        r.bag.golonganDarah,
        r.bag.rhesus,
        r.bag.volumeMl,
        formatShortDate(r.bag.tanggalAftap),
        formatShortDate(r.bag.tanggalExpired),
        r.bag.status,
      ])
    );
  };

  const incompatibleXmOptions = useMemo(
    () => crossmatches.filter((x) => x.hasil === 'tidak_cocok'),
    [crossmatches]
  );

  const damagedPagination = useTablePagination(reportData.damagedOrExpiredBags, 10);
  const returPagination = useTablePagination(reportData.returBags, 10);
  const incompPagination = useTablePagination(reportData.incompatibleXms, 10);
  const droppingPagination = useTablePagination(droppingData.rows, 10);
  const reactionsPagination = useTablePagination(reactions, 10);
  const referralsPagination = useTablePagination(referrals, 10);

  const handleExportDailyCsv = () => {
    const r = reportData;
    const rows: (string | number)[][] = [
      ['Periode Laporan', `${formatShortDate(r.fFrom)} s/d ${formatShortDate(r.fTo)}`],
      ['Permintaan Shift Pagi (07:00-14:00)', `${r.shiftCounts.pagi} permintaan (${r.shiftBags.pagi} kantong)`],
      ['Permintaan Shift Sore (14:00-21:00)', `${r.shiftCounts.sore} permintaan (${r.shiftBags.sore} kantong)`],
      ['Permintaan Shift Malam (21:00-07:00)', `${r.shiftCounts.malam} permintaan (${r.shiftBags.malam} kantong)`],
      ['Permintaan Tanpa Jam Tercatat', `${r.shiftCounts.tanpa_jam} permintaan (${r.shiftBags.tanpa_jam} kantong)`],
      ['Total Pemakaian / Pengeluaran Darah', r.issueRows.length],
      ['Jumlah Darah Batal', r.cancelRows.length],
      ['Penerimaan PMI / Dropping', `${r.receiptRows.length} BAST (${r.totalBagsReceived} kantong)`],
      ['Darah Rusak / Expired', r.damagedOrExpiredBags.length + r.badConditionIssues.length],
      ['Darah Retur ke PMI (Total Status Retur)', r.returBags.length],
      ['Jumlah Incompatible (Crossmatch)', r.incompatibleXms.length],
      ['Pemeriksaan Rujukan / Incompatible ke PMI', r.referralRows.length],
      ['Laporan Reaksi Transfusi', r.reactionRows.length],
    ];
    exportCsv(`laporan-bank-darah-${r.fFrom}-sd-${r.fTo}.csv`, ['Indikator Laporan', 'Jumlah / Keterangan'], rows);
  };

  // ---- Reaction Handlers ----
  const openCreateReaction = () => {
    setRxEditing(null);
    setRxIssuePick('');
    setRxTanggal(today);
    setRxJam(nowTimeHHMM());
    setRxNoRm('');
    setRxNama('');
    setRxTanggalLahir('');
    setRxNomorFormulir('');
    setRxRuangan(wardNames[0] || '');
    setRxNoKantong('');
    setRxKomponen('PRC');
    setRxGol('O');
    setRxRh('+');
    setRxJenis('alergi');
    setRxDerajat('ringan');
    setRxGejala('');
    setRxTindakan('');
    setRxStatus('dilaporkan');
    setRxHasil('');
    setRxCatatan('');
    setRxError(null);
    setRxModalOpen(true);
  };

  const openEditReaction = (rx: TransfusionReaction) => {
    setRxEditing(rx);
    setRxIssuePick('');
    setRxTanggal(rx.tanggalKejadian);
    setRxJam(rx.jamKejadian);
    setRxNoRm(rx.noRm);
    setRxNama(rx.namaPasien);
    setRxTanggalLahir(rx.tanggalLahirPasien || '');
    setRxNomorFormulir(rx.nomorFormulir || '');
    setRxRuangan(rx.ruangan);
    setRxNoKantong(rx.nomorKantong);
    setRxKomponen(rx.komponen);
    setRxGol(rx.golonganDarah);
    setRxRh(rx.rhesus);
    setRxJenis(rx.jenisReaksi);
    setRxDerajat(rx.derajat);
    setRxGejala(rx.gejala);
    setRxTindakan(rx.tindakanAwal);
    setRxStatus(rx.statusInvestigasi);
    setRxHasil(rx.hasilInvestigasi);
    setRxCatatan(rx.catatan);
    setRxError(null);
    setRxModalOpen(true);
  };

  const handlePickIssueForRx = (issueId: string) => {
    setRxIssuePick(issueId);
    const iss = issues.find((i) => i.id === issueId);
    if (!iss) return;
    const linkedReq = requests.find((r) => r.id === iss.requestId);
    const linkedXm = crossmatches.find((x) => x.id === iss.crossmatchId);
    setRxNoRm(iss.noRm);
    setRxNama(iss.namaPasien);
    setRxTanggalLahir(
      iss.tanggalLahirPasien || linkedXm?.tanggalLahirPasien || linkedReq?.tanggalLahirPasien || ''
    );
    setRxNomorFormulir(
      iss.nomorFormulir || linkedXm?.nomorFormulir || linkedReq?.nomorFormulir || ''
    );
    setRxRuangan(iss.ruanganTujuan);
    setRxNoKantong(iss.nomorKantong);
    setRxKomponen(iss.komponen);
    setRxGol(iss.golonganDarah);
    setRxRh(iss.rhesus);
  };

  const handleSaveReaction = async (e: React.FormEvent) => {
    e.preventDefault();
    setRxError(null);
    if (!rxNoRm.trim() || !rxNama.trim() || !rxNoKantong.trim() || !rxGejala.trim()) {
      setRxError('No. RM, nama pasien, nomor kantong, dan gejala wajib diisi.');
      return;
    }
    setRxSaving(true);
    try {
      if (rxEditing) {
        await updateDoc(doc(db, 'transfusion_reactions', rxEditing.id), {
          tanggalKejadian: rxTanggal,
          jamKejadian: rxJam,
          noRm: clampStr(rxNoRm.toUpperCase(), 40),
          namaPasien: clampStr(rxNama, 120),
          tanggalLahirPasien: clampStr(rxTanggalLahir, 32),
          nomorFormulir: clampStr(rxNomorFormulir, 64),
          ruangan: clampStr(rxRuangan || '-', 80),
          nomorKantong: clampStr(rxNoKantong.toUpperCase(), 64),
          komponen: rxKomponen,
          golonganDarah: rxGol,
          rhesus: rxRh,
          jenisReaksi: rxJenis,
          derajat: rxDerajat,
          gejala: clampStr(rxGejala, 500),
          tindakanAwal: clampStr(rxTindakan, 500),
          statusInvestigasi: rxStatus,
          hasilInvestigasi: clampStr(rxHasil, 500),
          catatan: clampStr(rxCatatan, 500),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Laporan reaksi transfusi ${rxEditing.nomorLaporan} berhasil diperbarui.`);
      } else {
        const id = generateDocId('rx');
        const nomorLaporan = generateRefNumber('RT');
        await setDoc(doc(db, 'transfusion_reactions', id), {
          nomorLaporan,
          tanggalKejadian: rxTanggal,
          jamKejadian: rxJam,
          noRm: clampStr(rxNoRm.toUpperCase(), 40),
          namaPasien: clampStr(rxNama, 120),
          tanggalLahirPasien: clampStr(rxTanggalLahir, 32),
          nomorFormulir: clampStr(rxNomorFormulir, 64),
          ruangan: clampStr(rxRuangan || '-', 80),
          nomorKantong: clampStr(rxNoKantong.toUpperCase(), 64),
          komponen: rxKomponen,
          golonganDarah: rxGol,
          rhesus: rxRh,
          jenisReaksi: rxJenis,
          derajat: rxDerajat,
          gejala: clampStr(rxGejala, 500),
          tindakanAwal: clampStr(rxTindakan, 500),
          statusInvestigasi: rxStatus,
          hasilInvestigasi: clampStr(rxHasil, 500),
          pelapor: clampStr(staffName, 100),
          catatan: clampStr(rxCatatan, 500),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Laporan reaksi transfusi ${nomorLaporan} berhasil disimpan.`);
      }
      setRxModalOpen(false);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          rxEditing ? OperationType.UPDATE : OperationType.CREATE,
          'transfusion_reactions'
        );
      } catch (wrapped) {
        setRxError(extractFriendlyError(wrapped));
      }
    } finally {
      setRxSaving(false);
    }
  };

  const handleDeleteReaction = async () => {
    if (!rxDeleteTarget) return;
    try {
      await deleteDoc(doc(db, 'transfusion_reactions', rxDeleteTarget.id));
      setRxDeleteTarget(null);
      setNotice('Laporan reaksi transfusi berhasil dihapus.');
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `transfusion_reactions/${rxDeleteTarget.id}`);
      } catch (wrapped) {
        setNotice(extractFriendlyError(wrapped));
      }
    }
  };

  // ---- Referral Handlers ----
  const openCreateReferral = () => {
    setRefEditing(null);
    setRefXmPick('');
    setRefTanggal(today);
    setRefJam(nowTimeHHMM());
    setRefTujuan(PMI_SOURCES[0]);
    setRefNoRm('');
    setRefNama('');
    setRefGol('O');
    setRefRh('+');
    setRefNoKantong('');
    setRefCrossId('');
    setRefJenis('incompatible');
    setRefStatus('dikirim');
    setRefTanggalHasil('');
    setRefHasil('');
    setRefCatatan('');
    setRefError(null);
    setRefModalOpen(true);
  };

  const openEditReferral = (item: PmiReferral) => {
    setRefEditing(item);
    setRefXmPick('');
    setRefTanggal(item.tanggalRujukan);
    setRefJam(item.jamRujukan);
    setRefTujuan(item.tujuanPmi);
    setRefNoRm(item.noRm);
    setRefNama(item.namaPasien);
    setRefGol(item.golonganDarah);
    setRefRh(item.rhesus);
    setRefNoKantong(item.nomorKantong);
    setRefCrossId(item.crossmatchId);
    setRefJenis(item.jenisPemeriksaan);
    setRefStatus(item.status);
    setRefTanggalHasil(item.tanggalHasil);
    setRefHasil(item.hasilRujukan);
    setRefCatatan(item.catatan);
    setRefError(null);
    setRefModalOpen(true);
  };

  const handlePickXmForReferral = (xmId: string) => {
    setRefXmPick(xmId);
    const xm = crossmatches.find((x) => x.id === xmId);
    if (!xm) return;
    setRefCrossId(xm.id);
    setRefNoRm(xm.noRm);
    setRefNama(xm.namaPasien);
    setRefGol(xm.golPasien);
    setRefRh(xm.rhPasien);
    setRefNoKantong(xm.nomorKantong);
    setRefJenis('incompatible');
  };

  const handleSaveReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    setRefError(null);
    if (!refNoRm.trim() || !refNama.trim() || !refTujuan.trim()) {
      setRefError('No. RM, nama pasien, dan tujuan PMI wajib diisi.');
      return;
    }
    setRefSaving(true);
    try {
      if (refEditing) {
        await updateDoc(doc(db, 'pmi_referrals', refEditing.id), {
          tujuanPmi: clampStr(refTujuan, 120),
          jenisPemeriksaan: refJenis,
          hasilRujukan: clampStr(refHasil, 500),
          status: refStatus,
          tanggalHasil: refTanggalHasil,
          catatan: clampStr(refCatatan, 500),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Rujukan PMI ${refEditing.nomorRujukan} berhasil diperbarui.`);
      } else {
        const id = generateDocId('ref');
        const nomorRujukan = generateRefNumber('RUJ');
        await setDoc(doc(db, 'pmi_referrals', id), {
          nomorRujukan,
          tanggalRujukan: refTanggal,
          jamRujukan: refJam,
          tujuanPmi: clampStr(refTujuan, 120),
          noRm: clampStr(refNoRm.toUpperCase(), 40),
          namaPasien: clampStr(refNama, 120),
          golonganDarah: refGol,
          rhesus: refRh,
          crossmatchId: refCrossId,
          nomorKantong: clampStr(refNoKantong.toUpperCase(), 64),
          jenisPemeriksaan: refJenis,
          hasilRujukan: clampStr(refHasil, 500),
          status: refStatus,
          tanggalHasil: refTanggalHasil,
          petugasPengirim: clampStr(staffName, 100),
          catatan: clampStr(refCatatan, 500),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Rujukan pemeriksaan PMI ${nomorRujukan} berhasil dicatat.`);
      }
      setRefModalOpen(false);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          refEditing ? OperationType.UPDATE : OperationType.CREATE,
          'pmi_referrals'
        );
      } catch (wrapped) {
        setRefError(extractFriendlyError(wrapped));
      }
    } finally {
      setRefSaving(false);
    }
  };

  const handleDeleteReferral = async () => {
    if (!refDeleteTarget) return;
    try {
      await deleteDoc(doc(db, 'pmi_referrals', refDeleteTarget.id));
      setRefDeleteTarget(null);
      setNotice('Catatan rujukan PMI berhasil dihapus.');
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `pmi_referrals/${refDeleteTarget.id}`);
      } catch (wrapped) {
        setNotice(extractFriendlyError(wrapped));
      }
    }
  };

  const severityBadge = (sev: ReactionSeverity) => {
    if (sev === 'berat') return 'bg-red-100 text-red-800';
    if (sev === 'sedang') return 'bg-amber-100 text-amber-800';
    return 'bg-slate-100 text-slate-700';
  };

  return (
    <div className="space-y-6">
      {/* Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto print:hidden">
        {(
          [
            { id: 'harian', label: 'Laporan Harian & Periode', icon: FileBarChart2 },
            { id: 'dropping', label: 'Laporan Dropping', icon: PackagePlus },
            { id: 'reaksi', label: `Reaksi Transfusi (${reactions.length})`, icon: AlertTriangle },
            { id: 'rujukan', label: `Rujukan PMI (${referrals.length})`, icon: Send },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-red-700 text-red-800 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 print:hidden">
          {notice}
        </div>
      )}

      {/* ================ SUB-TAB 1: LAPORAN HARIAN & PERIODE ================ */}
      {subTab === 'harian' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-4 print:hidden">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Dari Tanggal
                </label>
                <div className="w-[150px]">
                  <DateInput
                    compact
                    value={dateFrom}
                    onChange={setDateFrom}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Sampai Tanggal
                </label>
                <div className="w-[150px]">
                  <DateInput
                    compact
                    value={dateTo}
                    onChange={setDateTo}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDateFrom(today);
                  setDateTo(today);
                }}
                className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateFrom(`${today.slice(0, 7)}-01`);
                  setDateTo(today);
                }}
                className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Bulan Ini
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportDailyCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Ekspor CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak Laporan
              </button>
            </div>
          </div>

          <div className="hidden print:block border-b border-slate-300 pb-3 mb-4">
            <h2 className="text-lg font-bold text-slate-900">
              LAPORAN HARIAN / PERIODIK BANK DARAH RS TIARA BEKASI
            </h2>
            <p className="text-xs text-slate-600">
              Periode: {formatShortDate(reportData.fFrom)} s/d {formatShortDate(reportData.fTo)} ·
              Dicetak oleh {staffName}
            </p>
          </div>

          {/* Permintaan per Shift */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Jumlah Permintaan Darah per Shift
              </h3>
              <span className="text-xs font-mono text-slate-500">
                Total: {reportData.reqRows.length} order (
                {reportData.reqRows.reduce((s, r) => s + r.jumlahDiminta, 0)} kantong)
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-medium text-slate-500">Shift Pagi (07:00–14:00)</p>
                <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                  {reportData.shiftCounts.pagi}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {reportData.shiftBags.pagi} kantong diminta
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-medium text-slate-500">Shift Sore (14:00–21:00)</p>
                <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                  {reportData.shiftCounts.sore}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {reportData.shiftBags.sore} kantong diminta
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-medium text-slate-500">Shift Malam (21:00–07:00)</p>
                <p className="text-2xl font-semibold font-mono text-slate-900 mt-1">
                  {reportData.shiftCounts.malam}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {reportData.shiftBags.malam} kantong diminta
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-medium text-slate-500">Tanpa Jam Tercatat</p>
                <p className="text-2xl font-semibold font-mono text-slate-700 mt-1">
                  {reportData.shiftCounts.tanpa_jam}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {reportData.shiftBags.tanpa_jam} kantong diminta
                </p>
              </div>
            </div>
          </div>

          {/* Core Summary Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              {
                label: 'Pemakaian Darah (Keluar)',
                value: reportData.issueRows.length,
                sub: 'kantong diserahkan',
                tone: 'text-emerald-700',
              },
              {
                label: 'Darah Batal',
                value: reportData.cancelRows.length,
                sub: 'pembatalan tercatat',
                tone: 'text-slate-900',
              },
              {
                label: 'Penerimaan PMI / Dropping',
                value: reportData.totalBagsReceived,
                sub: `${reportData.receiptRows.length} dokumen BAST`,
                tone: 'text-sky-700',
              },
              {
                label: 'Darah Rusak / Expired',
                value:
                  reportData.damagedOrExpiredBags.length + reportData.badConditionIssues.length,
                sub: 'musnah / kedaluwarsa / tidak layak',
                tone: 'text-amber-700',
              },
              {
                label: 'Darah Retur ke PMI',
                value: reportData.returBags.length,
                sub: 'total kantong berstatus retur',
                tone: 'text-slate-800',
              },
              {
                label: 'Jumlah Incompatible',
                value: reportData.incompatibleXms.length,
                sub: 'crossmatch tidak cocok',
                tone: 'text-red-700',
              },
              {
                label: 'Rujukan PMI (Incompatible)',
                value: reportData.referralRows.length,
                sub: 'pemeriksaan rujukan',
                tone: 'text-indigo-700',
              },
              {
                label: 'Reaksi Transfusi',
                value: reportData.reactionRows.length,
                sub: 'laporan kejadian',
                tone: 'text-red-700',
              },
            ].map((card) => (
              <div key={card.label} className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-[11px] font-medium text-slate-500">{card.label}</p>
                <p className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${card.tone}`}>
                  {card.value}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">{card.sub}</p>
              </div>
            ))}
          </div>

          {/* Usage breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Rincian Pemakaian Darah per Komponen
              </h3>
              {reportData.usageByComp.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada pemakaian pada periode ini.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {reportData.usageByComp.map(([comp, count]) => (
                    <div key={comp} className="py-2 flex items-center justify-between">
                      <span className="font-medium text-slate-700">{comp}</span>
                      <span className="font-mono font-semibold text-slate-900">{count} kantong</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Rincian Pemakaian Darah per Golongan
              </h3>
              {reportData.usageByGol.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada pemakaian pada periode ini.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {reportData.usageByGol.map(([gol, count]) => (
                    <div
                      key={gol}
                      className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-center"
                    >
                      <p className="text-xs font-semibold text-slate-700">{gol}</p>
                      <p className="text-lg font-mono font-semibold text-slate-900 mt-0.5">
                        {count}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Dropping Charts in Daily/Period Report */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Grafik Dropping / Penerimaan PMI (Periode Terpilih)
                </h3>
                <p className="text-xs text-slate-500">
                  {reportData.droppingRows.length} kantong dropping tercatat pada{' '}
                  {formatShortDate(reportData.fFrom)} s/d {formatShortDate(reportData.fTo)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDropFrom(reportData.fFrom);
                  setDropTo(reportData.fTo);
                  setSubTab('dropping');
                }}
                className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap cursor-pointer print:hidden"
              >
                Filter per Komponen &amp; Golongan →
              </button>
            </div>
            <DroppingCharts
              rows={reportData.droppingRows}
              emptyMessage="Tidak ada kantong dropping PMI pada periode tanggal ini."
            />
          </div>

          {/* Detail Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
                <h4 className="text-xs font-semibold text-slate-800">
                  Darah Rusak / Expired ({reportData.damagedOrExpiredBags.length})
                </h4>
              </div>
              {reportData.damagedOrExpiredBags.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">Tidak ada kantong rusak / expired.</p>
              ) : (
                <>
                  <TableRowLimitBar
                    limit={damagedPagination.limit}
                    onLimitChange={damagedPagination.setLimit}
                    totalItems={damagedPagination.totalItems}
                    startIndex={damagedPagination.startIndex}
                    endIndex={damagedPagination.endIndex}
                    page={damagedPagination.page}
                    totalPages={damagedPagination.totalPages}
                    onPageChange={damagedPagination.setPage}
                    label="kantong"
                  />
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-slate-100">
                        {damagedPagination.visibleItems.map((b) => (
                          <tr key={b.id}>
                            <td className="py-2 px-4 font-mono text-slate-900">{b.nomorKantong}</td>
                            <td className="py-2 px-2 text-slate-600">
                              {componentLabel(b.komponen)} {b.golonganDarah}
                              {b.rhesus}
                            </td>
                            <td className="py-2 px-2 font-mono text-slate-500">
                              Exp {formatShortDate(b.tanggalExpired)}
                            </td>
                            <td className="py-2 px-4 text-right font-medium text-amber-800">
                              {b.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
                <h4 className="text-xs font-semibold text-slate-800">
                  Darah Retur ke PMI ({reportData.returBags.length})
                </h4>
              </div>
              {reportData.returBags.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">Tidak ada kantong retur ke PMI.</p>
              ) : (
                <>
                  <TableRowLimitBar
                    limit={returPagination.limit}
                    onLimitChange={returPagination.setLimit}
                    totalItems={returPagination.totalItems}
                    startIndex={returPagination.startIndex}
                    endIndex={returPagination.endIndex}
                    page={returPagination.page}
                    totalPages={returPagination.totalPages}
                    onPageChange={returPagination.setPage}
                    label="kantong"
                  />
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-slate-100">
                        {returPagination.visibleItems.map((b) => (
                          <tr key={b.id}>
                            <td className="py-2 px-4 font-mono text-slate-900">{b.nomorKantong}</td>
                            <td className="py-2 px-2 text-slate-600">
                              {componentLabel(b.komponen)} {b.golonganDarah}
                              {b.rhesus}
                            </td>
                            <td className="py-2 px-4 text-right text-slate-500">{b.asalPmi}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Incompatible Crossmatches in Period */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-800">
                Incompatible Crossmatch ({reportData.incompatibleXms.length})
              </h4>
              <span className="text-[11px] text-slate-500">
                Rujukan PMI pada periode: {reportData.referralRows.length}
              </span>
            </div>
            {reportData.incompatibleXms.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">
                Tidak ada hasil crossmatch incompatible pada periode ini.
              </p>
            ) : (
              <>
                <TableRowLimitBar
                  limit={incompPagination.limit}
                  onLimitChange={incompPagination.setLimit}
                  totalItems={incompPagination.totalItems}
                  startIndex={incompPagination.startIndex}
                  endIndex={incompPagination.endIndex}
                  page={incompPagination.page}
                  totalPages={incompPagination.totalPages}
                  onPageChange={incompPagination.setPage}
                  label="hasil"
                />
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="text-slate-500 border-b border-slate-100">
                      <tr>
                        <th className="py-2 px-4 text-left font-medium">Tanggal</th>
                        <th className="py-2 px-3 text-left font-medium">Pasien / No. RM</th>
                        <th className="py-2 px-3 text-left font-medium">Kantong Donor</th>
                        <th className="py-2 px-3 text-left font-medium">Mayor/Minor/AK/DCT</th>
                        <th className="py-2 px-4 text-left font-medium">Pemeriksa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {incompPagination.visibleItems.map((x) => (
                        <tr key={x.id}>
                          <td className="py-2 px-4 font-mono">{formatShortDate(x.tanggalUji)}</td>
                          <td className="py-2 px-3">
                            <span className="font-medium text-slate-900">{x.namaPasien}</span>{' '}
                            <span className="font-mono text-slate-500">({x.noRm})</span>
                          </td>
                          <td className="py-2 px-3 font-mono">
                            {x.nomorKantong} ({componentLabel(x.komponen)} {x.golDonor}
                            {x.rhDonor})
                          </td>
                          <td className="py-2 px-3 font-mono text-red-700 font-semibold">
                            {x.mayor} / {x.minor} / {x.autokontrol} / {x.dctIat}
                          </td>
                          <td className="py-2 px-4 text-slate-600">{x.pemeriksa}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================ SUB-TAB 2: LAPORAN DROPPING ================ */}
      {subTab === 'dropping' && (
        <div className="space-y-6">
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 print:hidden">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Dari Tanggal
                  </label>
                  <div className="w-[150px]">
                    <DateInput
                      compact
                      value={dropFrom}
                      onChange={setDropFrom}
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Sampai Tanggal
                  </label>
                  <div className="w-[150px]">
                    <DateInput
                      compact
                      value={dropTo}
                      onChange={setDropTo}
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Komponen Darah
                  </label>
                  <select
                    value={dropKomponen}
                    onChange={(e) => setDropKomponen(e.target.value as BloodComponent | 'semua')}
                    className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white min-w-[170px]"
                  >
                    <option value="semua">Semua Komponen</option>
                    {BLOOD_COMPONENTS.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.shortLabel} — {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Golongan Darah
                  </label>
                  <select
                    value={dropGolongan}
                    onChange={(e) => setDropGolongan(e.target.value as BloodGroup | 'semua')}
                    className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white min-w-[140px]"
                  >
                    <option value="semua">Semua Golongan</option>
                    {BLOOD_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        Golongan {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportDroppingCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Ekspor CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Cetak Laporan
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
              <span className="text-[11px] font-medium text-slate-500 mr-1">Pintasan:</span>
              <button
                type="button"
                onClick={() => {
                  setDropFrom(today);
                  setDropTo(today);
                }}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  setDropFrom(`${today.slice(0, 7)}-01`);
                  setDropTo(today);
                }}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Bulan Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  setDropFrom('');
                  setDropTo('');
                }}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Semua Tanggal
              </button>
              {droppingData.hasFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setDropFrom('');
                    setDropTo('');
                    setDropKomponen('semua');
                    setDropGolongan('semua');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md cursor-pointer ml-auto"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Filter
                </button>
              )}
            </div>
          </div>

          <div className="hidden print:block border-b border-slate-300 pb-3 mb-4">
            <h2 className="text-lg font-bold text-slate-900">
              LAPORAN DROPPING / PENERIMAAN PMI — BANK DARAH RS TIARA BEKASI
            </h2>
            <p className="text-xs text-slate-600">
              Periode: {dropFrom ? formatShortDate(dropFrom) : 'Awal'} s/d{' '}
              {dropTo ? formatShortDate(dropTo) : 'Sekarang'} · Komponen:{' '}
              {dropKomponen === 'semua' ? 'Semua' : componentLabel(dropKomponen)} · Golongan:{' '}
              {dropGolongan === 'semua' ? 'Semua' : dropGolongan} · Dicetak oleh {staffName}
            </p>
          </div>

          {/* KPI Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] font-medium text-slate-500">Total Kantong Dropping</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-sky-700 mt-1">
                {droppingData.rows.length}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">sesuai filter aktif</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] font-medium text-slate-500">Jumlah BAST Terkait</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {droppingData.uniqueBastCount}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">dokumen penerimaan PMI aktif</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] font-medium text-slate-500">Komponen Terbanyak</p>
              <p className="text-lg font-semibold text-slate-900 mt-1 truncate">
                {droppingData.topComp ? droppingData.topComp[0] : '-'}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {droppingData.topComp ? `${droppingData.topComp[1]} kantong` : 'Belum ada data'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] font-medium text-slate-500">Golongan Terbanyak</p>
              <p className="text-2xl font-semibold font-mono text-red-700 mt-1">
                {droppingData.topGol ? `Gol ${droppingData.topGol[0]}` : '-'}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {droppingData.topGol ? `${droppingData.topGol[1]} kantong` : 'Belum ada data'}
              </p>
            </div>
          </div>

          {/* Dynamic Dropping Charts */}
          <DroppingCharts
            rows={droppingData.rows}
            emptyMessage="Tidak ada kantong dropping PMI yang cocok dengan filter komponen dan golongan darah."
          />

          {/* Detailed Dropping Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-800">
                Daftar Kantong Dropping PMI ({droppingData.rows.length})
              </h4>
              <span className="text-[11px] text-slate-500">
                {dropKomponen === 'semua' ? 'Semua Komponen' : componentLabel(dropKomponen)} ·{' '}
                {dropGolongan === 'semua' ? 'Semua Golongan' : `Golongan ${dropGolongan}`}
              </span>
            </div>
            {droppingData.rows.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Tidak ada data kantong dropping sesuai filter yang dipilih.
              </p>
            ) : (
              <>
                <TableRowLimitBar
                  limit={droppingPagination.limit}
                  onLimitChange={droppingPagination.setLimit}
                  totalItems={droppingPagination.totalItems}
                  startIndex={droppingPagination.startIndex}
                  endIndex={droppingPagination.endIndex}
                  page={droppingPagination.page}
                  totalPages={droppingPagination.totalPages}
                  onPageChange={droppingPagination.setPage}
                  label="kantong"
                />
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                  <thead className="text-slate-500 border-b border-slate-100 bg-slate-50/50">
                    <tr>
                      <th className="py-2.5 px-4 text-left font-medium">Tanggal / Shift</th>
                      <th className="py-2.5 px-3 text-left font-medium">No. BAST / Kode PMI</th>
                      <th className="py-2.5 px-3 text-left font-medium">No. Kantong</th>
                      <th className="py-2.5 px-3 text-left font-medium">Komponen</th>
                      <th className="py-2.5 px-3 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">Gol/Rh</th>
                      <th className="py-2.5 px-3 text-right font-medium">Volume</th>
                      <th className="py-2.5 px-3 text-left font-medium">Aftap / Exp</th>
                      <th className="py-2.5 px-4 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {droppingPagination.visibleItems.map((r) => (
                      <tr key={r.bag.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-mono text-slate-900">
                            {formatShortDate(r.tanggalTerima)}
                          </div>
                          <div className="text-[11px] capitalize text-slate-500">
                            {r.receipt.shift ? `Shift ${r.receipt.shift}` : '-'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-semibold text-slate-900">
                            {r.nomorBast}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            <span className="font-mono">
                              {r.receipt.kodePermintaanPmi || '-'}
                            </span>{' '}
                            · {r.bag.asalPmi}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-900 whitespace-nowrap">
                          {r.bag.nomorKantong}
                        </td>
                        <td className="py-2.5 px-3 text-slate-800 whitespace-nowrap">
                          {componentLabel(r.bag.komponen)}
                        </td>
                        <td className="py-2.5 px-3 font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                          {r.bag.golonganDarah}
                          {r.bag.rhesus}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {r.bag.volumeMl} ml
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                          {formatShortDate(r.bag.tanggalAftap)} /{' '}
                          {formatShortDate(r.bag.tanggalExpired)}
                        </td>
                        <td className="py-2.5 px-4 text-right capitalize text-slate-700 whitespace-nowrap">
                          {r.bag.status.replace('_', ' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================ SUB-TAB 3: REAKSI TRANSFUSI ================ */}
      {subTab === 'reaksi' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Pelaporan kejadian reaksi transfusi beserta derajat keparahan, gejala klinis, dan
              status investigasi UTDRS.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    `reaksi-transfusi-${today}.csv`,
                    [
                      'No. Laporan',
                      'No. Formulir',
                      'Tanggal',
                      'Jam',
                      'No. RM',
                      'Nama Pasien',
                      'Tgl Lahir Pasien',
                      'Ruangan',
                      'No. Kantong',
                      'Jenis Reaksi',
                      'Derajat',
                      'Gejala',
                      'Status',
                    ],
                    reactions.map((r) => [
                      r.nomorLaporan,
                      r.nomorFormulir || '',
                      formatShortDate(r.tanggalKejadian),
                      r.jamKejadian,
                      r.noRm,
                      r.namaPasien,
                      r.tanggalLahirPasien ? formatShortDate(r.tanggalLahirPasien) : '',
                      r.ruangan,
                      r.nomorKantong,
                      REACTION_TYPE_LABELS[r.jenisReaksi],
                      r.derajat,
                      r.gejala,
                      r.statusInvestigasi,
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
                  onClick={openCreateReaction}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Laporkan Reaksi
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {reactions.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Belum ada laporan reaksi transfusi tercatat.
              </div>
            ) : (
              <>
                <TableRowLimitBar
                  limit={reactionsPagination.limit}
                  onLimitChange={reactionsPagination.setLimit}
                  totalItems={reactionsPagination.totalItems}
                  startIndex={reactionsPagination.startIndex}
                  endIndex={reactionsPagination.endIndex}
                  page={reactionsPagination.page}
                  totalPages={reactionsPagination.totalPages}
                  onPageChange={reactionsPagination.setPage}
                  label="laporan"
                />
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 text-left font-medium">No. Laporan / Waktu</th>
                      <th className="py-3 px-3 text-left font-medium">Pasien / Ruangan</th>
                      <th className="py-3 px-3 text-left font-medium">Kantong</th>
                      <th className="py-3 px-3 text-left font-medium">Jenis / Derajat</th>
                      <th className="py-3 px-3 text-left font-medium">Status</th>
                      <th className="py-3 px-4 text-right font-medium">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reactionsPagination.visibleItems.map((rx) => (
                      <tr key={rx.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          <div className="flex items-center gap-1.5 font-mono">
                            <span className="font-semibold text-slate-900">{rx.nomorLaporan}</span>
                            {rx.nomorFormulir && (
                              <span className="text-[11px] text-slate-600">
                                · Form: {rx.nomorFormulir}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-slate-500">
                            {formatShortDate(rx.tanggalKejadian)} · {rx.jamKejadian}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs">
                          <div className="font-medium text-slate-900">{rx.namaPasien}</div>
                          <div className="text-slate-500">
                            <span className="font-mono">{rx.noRm}</span>
                            {rx.tanggalLahirPasien && (
                              <span className="font-mono">
                                {' '}· Lahir {formatShortDate(rx.tanggalLahirPasien)}
                              </span>
                            )}{' '}
                            · {rx.ruangan}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs font-mono whitespace-nowrap">
                          {rx.nomorKantong}
                          {rx.komponen && (
                            <div className="text-slate-500 font-sans">
                              {componentLabel(rx.komponen)} {rx.golonganDarah}
                              {rx.rhesus}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs">
                          <div className="font-medium text-slate-900">
                            {REACTION_TYPE_LABELS[rx.jenisReaksi]}
                          </div>
                          <span
                            className={`inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-semibold uppercase rounded ${severityBadge(rx.derajat)}`}
                          >
                            {rx.derajat}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs capitalize text-slate-700">
                          {rx.statusInvestigasi}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditReaction(rx)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                            >
                              Edit
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setRxDeleteTarget(rx)}
                              className="p-1.5 text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer align-middle"
                              aria-label="Hapus laporan reaksi"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
        </div>
      )}

      {/* ================ SUB-TAB 3: RUJUKAN PMI ================ */}
      {subTab === 'rujukan' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Pencatatan sampel <strong>incompatible</strong>, screening antibodi positif, atau
              pemeriksaan rujukan yang dikirim ke UTD PMI.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    `rujukan-pmi-${today}.csv`,
                    [
                      'No. Rujukan',
                      'Tanggal',
                      'Tujuan PMI',
                      'No. RM',
                      'Nama Pasien',
                      'No. Kantong',
                      'Jenis Pemeriksaan',
                      'Status',
                      'Hasil Rujukan',
                    ],
                    referrals.map((r) => [
                      r.nomorRujukan,
                      formatShortDate(r.tanggalRujukan),
                      r.tujuanPmi,
                      r.noRm,
                      r.namaPasien,
                      r.nomorKantong,
                      REFERRAL_TYPE_LABELS[r.jenisPemeriksaan],
                      r.status,
                      r.hasilRujukan,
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
                  onClick={openCreateReferral}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Catat Rujukan PMI
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {referrals.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Belum ada catatan pemeriksaan rujukan / incompatible ke PMI.
              </div>
            ) : (
              <>
                <TableRowLimitBar
                  limit={referralsPagination.limit}
                  onLimitChange={referralsPagination.setLimit}
                  totalItems={referralsPagination.totalItems}
                  startIndex={referralsPagination.startIndex}
                  endIndex={referralsPagination.endIndex}
                  page={referralsPagination.page}
                  totalPages={referralsPagination.totalPages}
                  onPageChange={referralsPagination.setPage}
                  label="rujukan"
                />
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 text-left font-medium">No. Rujukan / Tanggal</th>
                      <th className="py-3 px-3 text-left font-medium">Pasien / No. RM</th>
                      <th className="py-3 px-3 text-left font-medium">Jenis Pemeriksaan</th>
                      <th className="py-3 px-3 text-left font-medium">Tujuan PMI</th>
                      <th className="py-3 px-3 text-left font-medium">Status / Hasil</th>
                      <th className="py-3 px-4 text-right font-medium">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {referralsPagination.visibleItems.map((ref) => (
                      <tr key={ref.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-900">
                            {ref.nomorRujukan}
                          </div>
                          <div className="font-mono text-slate-500">
                            {formatShortDate(ref.tanggalRujukan)} · {ref.jamRujukan}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs">
                          <div className="font-medium text-slate-900">{ref.namaPasien}</div>
                          <div className="font-mono text-slate-500">
                            {ref.noRm} · {ref.golonganDarah}
                            {ref.rhesus}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs">
                          <div className="text-slate-900 font-medium">
                            {REFERRAL_TYPE_LABELS[ref.jenisPemeriksaan]}
                          </div>
                          {ref.nomorKantong && (
                            <div className="font-mono text-slate-500">
                              Kantong {ref.nomorKantong}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700">{ref.tujuanPmi}</td>
                        <td className="py-3 px-3 text-xs">
                          <div className="font-semibold capitalize text-slate-800">
                            {ref.status.replace('_', ' ')}
                          </div>
                          {ref.hasilRujukan && (
                            <div className="text-[11px] text-slate-600 line-clamp-2 max-w-[200px]">
                              {ref.hasilRujukan}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditReferral(ref)}
                                className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setRefDeleteTarget(ref)}
                                className="p-1.5 text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer align-middle"
                                aria-label="Hapus rujukan PMI"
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
        </div>
      )}

      {/* ---- MODAL: Reaksi Transfusi ---- */}
      {rxModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {rxEditing ? 'Perbarui Laporan Reaksi Transfusi' : 'Laporkan Reaksi Transfusi'}
              </h3>
              <button
                type="button"
                onClick={() => setRxModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveReaction} className="p-5 overflow-y-auto space-y-3.5">
              {rxError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {rxError}
                </div>
              )}

              {!rxEditing && issues.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih Cepat dari Pengeluaran Darah (Opsional)
                  </label>
                  <select
                    value={rxIssuePick}
                    onChange={(e) => handlePickIssueForRx(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">-- Input manual atau pilih kantong keluar --</option>
                    {issues.slice(0, 60).map((iss) => (
                      <option key={iss.id} value={iss.id}>
                        {iss.nomorKantong} · {iss.namaPasien} (RM {iss.noRm}) · {iss.ruanganTujuan}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal *</label>
                  <DateInput
                    compact
                    value={rxTanggal}
                    onChange={setRxTanggal}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jam *</label>
                  <input
                    type="time"
                    value={rxJam}
                    onChange={(e) => setRxJam(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. RM *</label>
                  <input
                    required
                    value={rxNoRm}
                    onChange={(e) => setRxNoRm(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    No. Kantong *
                  </label>
                  <input
                    required
                    value={rxNoKantong}
                    onChange={(e) => setRxNoKantong(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Pasien *
                  </label>
                  <input
                    required
                    value={rxNama}
                    onChange={(e) => setRxNama(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ruangan *</label>
                  <input
                    required
                    value={rxRuangan}
                    onChange={(e) => setRxRuangan(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    No. Formulir
                  </label>
                  <input
                    type="text"
                    maxLength={64}
                    value={rxNomorFormulir}
                    onChange={(e) => setRxNomorFormulir(e.target.value)}
                    placeholder="Nomor formulir permintaan"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Lahir Pasien
                  </label>
                  <DateInput
                    compact
                    value={rxTanggalLahir}
                    onChange={setRxTanggalLahir}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Komponen</label>
                  <select
                    value={rxKomponen}
                    onChange={(e) => setRxKomponen(e.target.value as BloodComponent | '')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">-</option>
                    {BLOOD_COMPONENTS.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.shortLabel}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Golongan</label>
                  <select
                    value={rxGol}
                    onChange={(e) => setRxGol(e.target.value as BloodGroup | 'BELUM' | '')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {BLOOD_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Rhesus</label>
                  <select
                    value={rxRh}
                    onChange={(e) => setRxRh(e.target.value as Rhesus | 'BELUM' | '')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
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
                    Jenis Reaksi
                  </label>
                  <select
                    value={rxJenis}
                    onChange={(e) => setRxJenis(e.target.value as ReactionType)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {(Object.entries(REACTION_TYPE_LABELS) as [ReactionType, string][]).map(
                      ([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Derajat Keparahan
                  </label>
                  <select
                    value={rxDerajat}
                    onChange={(e) => setRxDerajat(e.target.value as ReactionSeverity)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ringan">Ringan</option>
                    <option value="sedang">Sedang</option>
                    <option value="berat">Berat</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status Investigasi
                  </label>
                  <select
                    value={rxStatus}
                    onChange={(e) => setRxStatus(e.target.value as ReactionStatus)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="dilaporkan">Dilaporkan</option>
                    <option value="investigasi">Dalam Investigasi</option>
                    <option value="selesai">Selesai</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Gejala Klinis *
                </label>
                <textarea
                  required
                  rows={2}
                  maxLength={500}
                  value={rxGejala}
                  onChange={(e) => setRxGejala(e.target.value)}
                  placeholder="Contoh: Demam 38.6°C, menggigil, urtikaria..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tindakan Awal
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={rxTindakan}
                    onChange={(e) => setRxTindakan(e.target.value)}
                    placeholder="Transfusi dihentikan, lapor DPJP..."
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hasil Investigasi
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={rxHasil}
                    onChange={(e) => setRxHasil(e.target.value)}
                    placeholder="Crossmatch ulang cocok, DCT negatif..."
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setRxModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={rxSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {rxSaving ? 'Menyimpan...' : 'Simpan Laporan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---- MODAL: Rujukan PMI ---- */}
      {refModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 inline-flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-red-700" />
                {refEditing ? 'Perbarui Rujukan PMI' : 'Catat Rujukan Incompatible / PMI'}
              </h3>
              <button
                type="button"
                onClick={() => setRefModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveReferral} className="p-5 overflow-y-auto space-y-3.5">
              {refError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {refError}
                </div>
              )}

              {!refEditing && incompatibleXmOptions.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih Cepat dari Crossmatch Incompatible (Opsional)
                  </label>
                  <select
                    value={refXmPick}
                    onChange={(e) => handlePickXmForReferral(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">-- Input manual atau pilih hasil incompatible --</option>
                    {incompatibleXmOptions.slice(0, 50).map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.nomorCrossmatch} · {x.namaPasien} (RM {x.noRm}) · Kantong{' '}
                        {x.nomorKantong}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal *</label>
                  <DateInput
                    compact
                    disabled={Boolean(refEditing)}
                    value={refTanggal}
                    onChange={setRefTanggal}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jam</label>
                  <input
                    type="time"
                    disabled={Boolean(refEditing)}
                    value={refJam}
                    onChange={(e) => setRefJam(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tujuan PMI *
                  </label>
                  <input
                    required
                    list="pmi-ref-sources"
                    value={refTujuan}
                    onChange={(e) => setRefTujuan(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                  <datalist id="pmi-ref-sources">
                    {PMI_SOURCES.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. RM *</label>
                  <input
                    required
                    disabled={Boolean(refEditing)}
                    value={refNoRm}
                    onChange={(e) => setRefNoRm(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Pasien *
                  </label>
                  <input
                    required
                    disabled={Boolean(refEditing)}
                    value={refNama}
                    onChange={(e) => setRefNama(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Golongan</label>
                  <select
                    disabled={Boolean(refEditing)}
                    value={refGol}
                    onChange={(e) => setRefGol(e.target.value as BloodGroup | 'BELUM')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    {BLOOD_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                    <option value="BELUM">BELUM</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Rhesus</label>
                  <select
                    disabled={Boolean(refEditing)}
                    value={refRh}
                    onChange={(e) => setRefRh(e.target.value as Rhesus | 'BELUM')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    {RHESUS_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                    <option value="BELUM">BELUM</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    No. Kantong
                  </label>
                  <input
                    disabled={Boolean(refEditing)}
                    value={refNoKantong}
                    onChange={(e) => setRefNoKantong(e.target.value)}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jenis Pemeriksaan
                  </label>
                  <select
                    value={refJenis}
                    onChange={(e) => setRefJenis(e.target.value as ReferralType)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {(Object.entries(REFERRAL_TYPE_LABELS) as [ReferralType, string][]).map(
                      ([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={refStatus}
                    onChange={(e) => setRefStatus(e.target.value as ReferralStatus)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="dikirim">Dikirim</option>
                    <option value="proses_pmi">Proses di PMI</option>
                    <option value="selesai">Selesai</option>
                    <option value="dibatalkan">Dibatalkan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Hasil
                  </label>
                  <DateInput
                    compact
                    value={refTanggalHasil}
                    onChange={setRefTanggalHasil}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hasil Pemeriksaan Rujukan
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={refHasil}
                  onChange={(e) => setRefHasil(e.target.value)}
                  placeholder="Isi hasil identifikasi antibodi / saran darah dari PMI..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setRefModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={refSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {refSaving ? 'Menyimpan...' : 'Simpan Rujukan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete confirmation modals */}
      {rxDeleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 space-y-4">
            <h4 className="text-sm font-semibold text-slate-900">Hapus Laporan Reaksi?</h4>
            <p className="text-xs text-slate-600">
              Laporan <strong>{rxDeleteTarget.nomorLaporan}</strong> akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRxDeleteTarget(null)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeleteReaction}
                className="px-3 py-1.5 text-xs text-white bg-red-700 rounded-lg cursor-pointer"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {refDeleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 space-y-4">
            <h4 className="text-sm font-semibold text-slate-900">Hapus Catatan Rujukan PMI?</h4>
            <p className="text-xs text-slate-600">
              Rujukan <strong>{refDeleteTarget.nomorRujukan}</strong> akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefDeleteTarget(null)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeleteReferral}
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
