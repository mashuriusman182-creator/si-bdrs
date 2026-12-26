import { useEffect, useMemo, useRef, useState } from 'react';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import {
  AlertTriangle,
  ArrowRightFromLine,
  Camera,
  Download,
  Eye,
  FlaskConical,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  Agglutination,
  AntibodyScreen,
  BloodBag,
  BloodCancellation,
  BloodComponentConfig,
  BloodGroup,
  BloodIssue,
  BloodRequest,
  CrossmatchMethod,
  CrossmatchRecord,
  CrossmatchResult,
  Rhesus,
} from '../types/bloodBank';
import { AGGLUTINATION_OPTIONS, BLOOD_GROUPS, RHESUS_OPTIONS } from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  calcDurationLabel,
  clampStr,
  componentLabel,
  crossmatchResultMeta,
  exportCsv,
  extractFriendlyError,
  formatShortDate,
  generateDocId,
  generateRefNumber,
  getAllowedDonorGroups,
  getBloodGroupMismatchInfo,
  nowTimeHHMM,
  todayIsoDate,
} from '../lib/utils';
import { RequestSummaryPreviewModal } from './RequestSummaryPreviewModal';
import { DateInput } from './DateInput';
import { CancelBloodModal, type CancelBloodTarget } from './CancelBloodModal';
import { LabAttachmentModal } from './LabAttachmentModal';

class CrossmatchConflictError extends Error {}

interface CrossmatchViewProps {
  crossmatches: CrossmatchRecord[];
  requests: BloodRequest[];
  bags: BloodBag[];
  issues: BloodIssue[];
  cancellations: BloodCancellation[];
  componentConfigs: BloodComponentConfig[];
  uid: string;
  staffName: string;
  canEdit: boolean;
  preselectedRequestId: string | null;
  onClearPreselect: () => void;
  onProceedToIssue: (crossmatchId: string) => void;
  onRefresh: () => Promise<void>;
}

export function CrossmatchView({
  crossmatches,
  requests,
  bags,
  issues,
  cancellations,
  componentConfigs,
  uid,
  staffName,
  canEdit,
  preselectedRequestId,
  onClearPreselect,
  onProceedToIssue,
  onRefresh,
}: CrossmatchViewProps) {
  const configMap = useMemo(
    () => new Map(componentConfigs.map((c) => [c.code, c])),
    [componentConfigs]
  );

  const issueByXmId = useMemo(() => {
    const map = new Map<string, BloodIssue>();
    for (const iss of issues) {
      map.set(iss.crossmatchId, iss);
    }
    return map;
  }, [issues]);

  const bagMap = useMemo(() => new Map(bags.map((b) => [b.id, b])), [bags]);
  const reqMap = useMemo(() => new Map(requests.map((r) => [r.id, r])), [requests]);

  // Fulfillment stats per requestId (how many bags crossmatched/reserved/issued vs jumlahDiminta)
  const fulfillmentByReqId = useMemo(() => {
    const map = new Map<
      string,
      {
        linkedCrosses: CrossmatchRecord[];
        activeMatchedCount: number;
        reservedCount: number;
        issuedCount: number;
      }
    >();
    for (const req of requests) {
      const linked = crossmatches.filter((x) => x.requestId === req.id);
      const activeMatched = linked.filter((x) => x.hasil === 'cocok');
      const reservedCount = activeMatched.filter((x) => {
        const bag = bagMap.get(x.bagId);
        return bag?.status === 'reserved' && bag.reservedRequestId === req.id;
      }).length;
      const issuedCount = issues.filter((i) => {
        if (i.requestId !== req.id) return false;
        const bag = bagMap.get(i.bagId);
        return bag?.status === 'keluar' && bag.issuedIssueId === i.id;
      }).length;
      map.set(req.id, {
        linkedCrosses: linked,
        activeMatchedCount: activeMatched.length,
        reservedCount,
        issuedCount,
      });
    }
    return map;
  }, [requests, crossmatches, issues, bagMap]);

  const xmPagination = useTablePagination(crossmatches, 10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingXm, setEditingXm] = useState<CrossmatchRecord | null>(null);
  const [previewXm, setPreviewXm] = useState<CrossmatchRecord | null>(null);
  const [photoXm, setPhotoXm] = useState<CrossmatchRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CancelBloodTarget | null>(null);
  const [requestId, setRequestId] = useState('');
  const [bagId, setBagId] = useState('');
  const [includeCompatibleGroups, setIncludeCompatibleGroups] = useState(false);
  const [golPasien, setGolPasien] = useState<BloodGroup>('O');
  const [rhPasien, setRhPasien] = useState<Rhesus>('+');
  const [tanggalLahirPasien, setTanggalLahirPasien] = useState('');
  const [nomorFormulir, setNomorFormulir] = useState('');
  const [metode, setMetode] = useState<CrossmatchMethod>('gel_test');
  const [skriningAntibodi, setSkriningAntibodi] = useState<AntibodyScreen>('negatif');
  const [mayor, setMayor] = useState<Agglutination>('-');
  const [minor, setMinor] = useState<Agglutination>('-');
  const [autokontrol, setAutokontrol] = useState<Agglutination>('-');
  const [dctIat, setDctIat] = useState<Agglutination>('-');
  const [hasil, setHasil] = useState<CrossmatchResult>('cocok');
  const [tanggalUji, setTanggalUji] = useState(todayIsoDate());
  const [jamMulaiCross, setJamMulaiCross] = useState(nowTimeHHMM());
  const [jamSelesaiCross, setJamSelesaiCross] = useState(nowTimeHHMM());
  const [pemeriksa, setPemeriksa] = useState(staffName);
  const [verifikator, setVerifikator] = useState('');
  const [catatan, setCatatan] = useState('');
  // Confirmation is tied to the exact bag + patient group it was given for, so it
  // automatically invalidates when either changes (and survives unrelated data refreshes).
  const [mismatchConfirmedKey, setMismatchConfirmedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [sessionSavedCount, setSessionSavedCount] = useState(0);
  const formScrollRef = useRef<HTMLFormElement>(null);

  const activeRequests = useMemo(
    () => requests.filter((r) => r.status !== 'terdistribusi' && r.status !== 'batal'),
    [requests]
  );

  const selectedRequest = useMemo(
    () =>
      editingXm
        ? reqMap.get(editingXm.requestId) || null
        : activeRequests.find((r) => r.id === requestId) || null,
    [editingXm, reqMap, activeRequests, requestId]
  );

  const allowedDonorGroups = useMemo(() => {
    if (!selectedRequest) return [] as BloodGroup[];
    if (!includeCompatibleGroups) return [golPasien];
    return getAllowedDonorGroups(
      configMap.get(selectedRequest.komponen),
      golPasien,
      selectedRequest.komponen
    );
  }, [selectedRequest, includeCompatibleGroups, configMap, golPasien]);

  const eligibleBags = useMemo(() => {
    if (!selectedRequest) return [];
    const alreadyCrossedBagIds = new Set(
      crossmatches
        .filter((x) => x.requestId === selectedRequest.id && x.hasil !== 'dibatalkan')
        .map((x) => x.bagId)
    );
    return bags
      .filter((b) => {
        if (b.status !== 'tersedia' || b.hasilImltd !== 'non_reaktif') return false;
        if (alreadyCrossedBagIds.has(b.id)) return false;
        if (b.komponen !== selectedRequest.komponen) return false;
        if (!includeCompatibleGroups) {
          return b.golonganDarah === golPasien && b.rhesus === rhPasien;
        }
        const rhOk = b.rhesus === rhPasien || (rhPasien === '+' && b.rhesus === '-');
        return allowedDonorGroups.includes(b.golonganDarah) && rhOk;
      })
      .sort((a, b) => a.tanggalExpired.localeCompare(b.tanggalExpired));
  }, [bags, crossmatches, selectedRequest, includeCompatibleGroups, golPasien, rhPasien, allowedDonorGroups]);

  const selectedBag = useMemo(() => bags.find((b) => b.id === bagId) || null, [bags, bagId]);

  const mismatchInfo = useMemo(() => {
    if (!selectedBag) return null;
    return getBloodGroupMismatchInfo(
      selectedBag.golonganDarah,
      selectedBag.rhesus,
      golPasien,
      rhPasien,
      selectedBag.komponen,
      configMap.get(selectedBag.komponen)
    );
  }, [selectedBag, golPasien, rhPasien, configMap]);

  const mismatchKey = `${bagId}|${golPasien}|${rhPasien}`;
  const mismatchConfirmed = mismatchConfirmedKey === mismatchKey;
  const mismatchSeverity = mismatchInfo?.severity;

  useEffect(() => {
    if (editingXm) return;
    if (bagId && !eligibleBags.some((b) => b.id === bagId)) {
      setBagId('');
    }
  }, [editingXm, bagId, eligibleBags]);

  useEffect(() => {
    if (!preselectedRequestId || !canEdit) return;
    // Wait for requests to load instead of silently dropping the preselection.
    if (requests.length === 0) return;
    const req = activeRequests.find((r) => r.id === preselectedRequestId);
    if (req) openNewModal(req);
    onClearPreselect();
  }, [preselectedRequestId, requests.length, activeRequests, canEdit, onClearPreselect]);

  useEffect(() => {
    if (editingXm) return;
    if (mayor !== '-' || minor !== '-' || autokontrol !== '-') {
      setHasil('tidak_cocok');
    } else if (dctIat !== '-' || skriningAntibodi === 'positif') {
      setHasil('konfirmasi');
    } else if (mismatchSeverity === 'critical') {
      setHasil('tidak_cocok');
    } else {
      setHasil('cocok');
    }
  }, [editingXm, mayor, minor, autokontrol, dctIat, skriningAntibodi, mismatchSeverity]);

  const openNewModal = (req: BloodRequest | undefined) => {
    setEditingXm(null);
    setRequestId(req?.id || '');
    setGolPasien(req && req.golonganDarah !== 'BELUM' ? req.golonganDarah : 'O');
    setRhPasien(req && req.rhesus !== 'BELUM' ? req.rhesus : '+');
    setTanggalLahirPasien(req?.tanggalLahirPasien || '');
    setNomorFormulir(req?.nomorFormulir || '');
    setIncludeCompatibleGroups(false);
    setBagId('');
    setMetode('gel_test');
    setSkriningAntibodi('negatif');
    setMayor('-');
    setMinor('-');
    setAutokontrol('-');
    setDctIat('-');
    setHasil('cocok');
    const now = nowTimeHHMM();
    setTanggalUji(todayIsoDate());
    setJamMulaiCross(now);
    setJamSelesaiCross(now);
    setPemeriksa(staffName);
    setVerifikator('');
    setCatatan('');
    setMismatchConfirmedKey(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    setSessionSavedCount(0);
    setModalOpen(true);
  };

  const openModal = () => openNewModal(activeRequests[0]);

  const openEditModal = (xm: CrossmatchRecord) => {
    const req = reqMap.get(xm.requestId);
    setEditingXm(xm);
    setRequestId(xm.requestId);
    setBagId(xm.bagId);
    setIncludeCompatibleGroups(false);
    setGolPasien(xm.golPasien);
    setRhPasien(xm.rhPasien);
    setTanggalLahirPasien(xm.tanggalLahirPasien || req?.tanggalLahirPasien || '');
    setNomorFormulir(xm.nomorFormulir || req?.nomorFormulir || '');
    setMetode(xm.metode);
    setSkriningAntibodi(xm.skriningAntibodi);
    setMayor(xm.mayor);
    setMinor(xm.minor);
    setAutokontrol(xm.autokontrol);
    setDctIat(xm.dctIat);
    setHasil(xm.hasil);
    setTanggalUji(xm.tanggalUji);
    setJamMulaiCross(xm.jamMulaiCross || '');
    setJamSelesaiCross(xm.jamSelesaiCross || '');
    setPemeriksa(xm.pemeriksa);
    setVerifikator(xm.verifikator || '');
    setCatatan(xm.catatan || '');
    setMismatchConfirmedKey(`${xm.bagId}|${xm.golPasien}|${xm.rhPasien}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    setSessionSavedCount(0);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingXm) {
      if (mismatchInfo?.severity === 'critical' && hasil === 'cocok' && !mismatchConfirmed) {
        setErrorMsg(
          'Golongan darah/Rhesus donor dan pasien tidak cocok. Centang konfirmasi verifikasi terlebih dahulu atau ubah kesimpulan.'
        );
        return;
      }
      setSaving(true);
      setErrorMsg(null);
      const xm = editingXm;
      const xmRef = doc(db, 'crossmatches', xm.id);
      const bagRef = doc(db, 'blood_bags', xm.bagId);
      const reqRef = doc(db, 'blood_requests', xm.requestId);
      const wasCocok = xm.hasil === 'cocok';
      const nowCocok = hasil === 'cocok';
      const thisBagCounted =
        wasCocok &&
        bagMap.get(xm.bagId)?.status === 'reserved' &&
        bagMap.get(xm.bagId)?.reservedRequestId === xm.requestId;
      const otherReservedCount = Math.max(
        0,
        (fulfillmentByReqId.get(xm.requestId)?.reservedCount || 0) - (thisBagCounted ? 1 : 0)
      );
      try {
        await runTransaction(db, async (tx) => {
          const bagSnap = await tx.get(bagRef);
          const reqSnap = await tx.get(reqRef);
          const bag = bagSnap.exists() ? (bagSnap.data() as Omit<BloodBag, 'id'>) : null;
          const reqData = reqSnap.exists() ? (reqSnap.data() as Omit<BloodRequest, 'id'>) : null;
          const requestOpen =
            !!reqData && reqData.status !== 'terdistribusi' && reqData.status !== 'batal';

          if (wasCocok !== nowCocok) {
            if (!bag) {
              throw new CrossmatchConflictError(
                `Kantong ${xm.nomorKantong} tidak ditemukan, kesimpulan tidak dapat diubah.`
              );
            }
            if (wasCocok) {
              if (bag.status === 'keluar') {
                throw new CrossmatchConflictError(
                  `Kantong ${xm.nomorKantong} sudah dikeluarkan. Gunakan menu pembatalan pengeluaran untuk mengubah hasil.`
                );
              }
              if (bag.status === 'reserved' && bag.reservedRequestId === xm.requestId) {
                tx.update(bagRef, {
                  status: 'tersedia',
                  reservedRequestId: '',
                  reservedPasien: '',
                  catatan: clampStr(
                    `Dikembalikan ke stok: hasil crossmatch ${xm.nomorCrossmatch} diubah menjadi ${crossmatchResultMeta(hasil).label}`,
                    500
                  ),
                  updatedAt: serverTimestamp(),
                });
              }
              if (requestOpen) {
                tx.update(reqRef, {
                  status: otherReservedCount > 0 ? 'siap_diambil' : 'proses_crossmatch',
                  updatedAt: serverTimestamp(),
                });
              }
            } else {
              if (!requestOpen) {
                throw new CrossmatchConflictError(
                  'Permintaan sudah terdistribusi/batal sehingga kantong tidak dapat dipesan.'
                );
              }
              if (bag.status !== 'tersedia' || bag.hasilImltd !== 'non_reaktif') {
                throw new CrossmatchConflictError(
                  `Kantong ${xm.nomorKantong} sudah tidak tersedia (status: ${bag.status}), tidak dapat diubah menjadi Cocok.`
                );
              }
              tx.update(bagRef, {
                status: 'reserved',
                reservedRequestId: xm.requestId,
                reservedPasien: clampStr(xm.namaPasien, 120),
                catatan: clampStr(`Terpesan hasil crossmatch cocok (${xm.noRm})`, 500),
                updatedAt: serverTimestamp(),
              });
              tx.update(reqRef, { status: 'siap_diambil', updatedAt: serverTimestamp() });
            }
          }

          tx.update(xmRef, {
            tanggalLahirPasien: clampStr(tanggalLahirPasien, 32),
            nomorFormulir: clampStr(nomorFormulir, 64),
            golPasien,
            rhPasien,
            metode,
            skriningAntibodi,
            mayor,
            minor,
            autokontrol,
            dctIat,
            hasil,
            pemeriksa: clampStr(pemeriksa || staffName, 100),
            verifikator: clampStr(verifikator, 100),
            tanggalUji: clampStr(tanggalUji || todayIsoDate(), 32),
            jamMulaiCross: clampStr(jamMulaiCross, 16),
            jamSelesaiCross: clampStr(jamSelesaiCross, 16),
            catatan: clampStr(catatan, 500),
            updatedAt: serverTimestamp(),
          });
        });
        setModalOpen(false);
        setEditingXm(null);
        await onRefresh();
      } catch (err) {
        if (err instanceof CrossmatchConflictError) {
          setErrorMsg(err.message);
          return;
        }
        try {
          handleFirestoreError(err, OperationType.UPDATE, `crossmatches/${editingXm.id}`);
        } catch (wrapped) {
          setErrorMsg(extractFriendlyError(wrapped));
        }
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!selectedRequest || !selectedBag) {
      setErrorMsg('Pilih permintaan pasien dan kantong darah donor terlebih dahulu.');
      return;
    }

    if (mismatchInfo?.severity === 'critical' && hasil === 'cocok' && !mismatchConfirmed) {
      setErrorMsg(
        'Golongan darah/Rhesus donor dan pasien tidak cocok. Centang konfirmasi verifikasi terlebih dahulu atau ubah kesimpulan.'
      );
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    const crossmatchId = generateDocId('xm');
    const mismatchPrefix = mismatchInfo?.isDifferent
      ? `[Beda Golongan: Pasien ${golPasien}${rhPasien} / Donor ${selectedBag.golonganDarah}${selectedBag.rhesus}] `
      : '';
    try {
      const bagRef = doc(db, 'blood_bags', selectedBag.id);
      const reqRef = doc(db, 'blood_requests', selectedRequest.id);
      await runTransaction(db, async (tx) => {
        if (hasil === 'cocok') {
          const bagSnap = await tx.get(bagRef);
          const bag = bagSnap.exists() ? (bagSnap.data() as Omit<BloodBag, 'id'>) : null;
          if (!bag || bag.status !== 'tersedia' || bag.hasilImltd !== 'non_reaktif') {
            throw new CrossmatchConflictError(
              `Kantong ${selectedBag.nomorKantong} sudah tidak tersedia (mungkin baru dipesan petugas lain). Pilih kantong lain.`
            );
          }
        }
        tx.set(doc(db, 'crossmatches', crossmatchId), {
          nomorCrossmatch: generateRefNumber('XM'),
          requestId: selectedRequest.id,
          nomorPermintaan: clampStr(selectedRequest.nomorPermintaan, 64),
          namaPasien: clampStr(selectedRequest.namaPasien, 120),
          noRm: clampStr(selectedRequest.noRm, 40),
          tanggalLahirPasien: clampStr(tanggalLahirPasien, 32),
          nomorFormulir: clampStr(nomorFormulir, 64),
          bagId: selectedBag.id,
          nomorKantong: clampStr(selectedBag.nomorKantong, 64),
          komponen: selectedBag.komponen,
          golPasien,
          rhPasien,
          golDonor: selectedBag.golonganDarah,
          rhDonor: selectedBag.rhesus,
          metode,
          skriningAntibodi,
          mayor,
          minor,
          autokontrol,
          dctIat,
          hasil,
          pemeriksa: clampStr(pemeriksa || staffName, 100),
          verifikator: clampStr(verifikator, 100),
          tanggalUji: clampStr(tanggalUji || todayIsoDate(), 32),
          jamMulaiCross: clampStr(jamMulaiCross, 16),
          jamSelesaiCross: clampStr(jamSelesaiCross, 16),
          catatan: clampStr(`${mismatchPrefix}${catatan}`, 500),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (hasil === 'cocok') {
          tx.update(bagRef, {
            status: 'reserved',
            reservedRequestId: selectedRequest.id,
            reservedPasien: clampStr(selectedRequest.namaPasien, 120),
            catatan: clampStr(`Terpesan hasil crossmatch cocok (${selectedRequest.noRm})`, 500),
            updatedAt: serverTimestamp(),
          });
          tx.update(reqRef, {
            golonganDarah: golPasien,
            rhesus: rhPasien,
            status: 'siap_diambil',
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(reqRef, {
            golonganDarah: golPasien,
            rhesus: rhPasien,
            status: 'proses_crossmatch',
            updatedAt: serverTimestamp(),
          });
        }
      });

      const prevStats = fulfillmentByReqId.get(selectedRequest.id);
      const prevFulfilledCount = (prevStats?.issuedCount || 0) + (prevStats?.reservedCount || 0);
      const nextFulfilledCount = prevFulfilledCount + (hasil === 'cocok' ? 1 : 0);
      const remainingAfterSave = Math.max(0, selectedRequest.jumlahDiminta - nextFulfilledCount);
      const savedBagLabel = `${selectedBag.nomorKantong} (${selectedBag.golonganDarah}${selectedBag.rhesus})`;

      await onRefresh();

      if (selectedRequest.jumlahDiminta > 1 && remainingAfterSave > 0) {
        setSessionSavedCount((prev) => prev + 1);
        setBagId('');
        setMayor('-');
        setMinor('-');
        setAutokontrol('-');
        setDctIat('-');
        setHasil('cocok');
        setCatatan('');
        setMismatchConfirmedKey(null);
        setSuccessMsg(
          hasil === 'cocok'
            ? `Kantong ${savedBagLabel} tersimpan (${nextFulfilledCount}/${selectedRequest.jumlahDiminta}). Silakan lanjut input kantong berikutnya (sisa ${remainingAfterSave} kantong).`
            : `Kantong ${savedBagLabel} tersimpan (${crossmatchResultMeta(hasil).label}). Pemenuhan saat ini ${nextFulfilledCount}/${selectedRequest.jumlahDiminta}, silakan lanjut input kantong pengganti.`
        );
        formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setSuccessMsg(null);
        setSessionSavedCount(0);
        setModalOpen(false);
      }
    } catch (err) {
      if (err instanceof CrossmatchConflictError) {
        setErrorMsg(err.message);
        return;
      }
      try {
        handleFirestoreError(err, OperationType.WRITE, 'crossmatches');
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  const openCancelModal = (xm: CrossmatchRecord) => {
    setCancelTarget({
      sumberBatal: 'crossmatch',
      crossmatch: xm,
      bag: bagMap.get(xm.bagId) || null,
      request: reqMap.get(xm.requestId) || null,
      issue: issueByXmId.get(xm.id) || null,
    });
  };

  const handleExport = () => {
    exportCsv(
      `crossmatch-${todayIsoDate()}.csv`,
      [
        'No. Crossmatch',
        'Tanggal Cross',
        'Tanggal Keluar',
        'Jam Permintaan',
        'Jam Cross',
        'Selesai Cross',
        'Jam Diserahkan',
        'No. Permintaan',
        'No. Formulir',
        'Pemenuhan',
        'Pasien',
        'No. RM',
        'Tgl Lahir Pasien',
        'Gol Pasien',
        'No. Kantong',
        'Gol Donor',
        'Keterangan Golongan',
        'Metode',
        'Mayor',
        'Minor',
        'Autokontrol',
        'DCT/IAT',
        'Hasil',
        'Pemeriksa',
        'Catatan',
      ],
      crossmatches.map((c) => {
        const req = reqMap.get(c.requestId);
        const iss = issueByXmId.get(c.id);
        const dob = c.tanggalLahirPasien || req?.tanggalLahirPasien || '';
        return [
          c.nomorCrossmatch,
          formatShortDate(c.tanggalUji),
          iss?.tanggalKeluar ? formatShortDate(iss.tanggalKeluar) : '',
          req?.jamPermintaan || '',
          c.jamMulaiCross || '',
          c.jamSelesaiCross || '',
          iss?.jamKeluar || '',
          c.nomorPermintaan,
          c.nomorFormulir || req?.nomorFormulir || '',
          req ? `${req.jumlahTerpenuhi}/${req.jumlahDiminta}` : '',
          c.namaPasien,
          c.noRm,
          dob ? formatShortDate(dob) : '',
          `${c.golPasien}${c.rhPasien}`,
          c.nomorKantong,
          `${c.golDonor}${c.rhDonor}`,
          c.golPasien === c.golDonor && c.rhPasien === c.rhDonor ? 'Identik' : 'Beda Golongan',
          c.metode,
          c.mayor,
          c.minor,
          c.autokontrol,
          c.dctIat,
          c.hasil,
          c.pemeriksa,
          c.catatan,
        ];
      })
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Pencatatan uji silang serasi (Gel Test / Tube Test). Sistem memberi peringatan bila
          golongan darah donor berbeda dari pasien dan mendukung pembatalan serta pengembalian
          kantong ke stok.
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
              Input Hasil Crossmatch
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {crossmatches.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-slate-500">
            Belum ada catatan hasil crossmatch.
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={xmPagination.limit}
              onLimitChange={xmPagination.setLimit}
              totalItems={xmPagination.totalItems}
              startIndex={xmPagination.startIndex}
              endIndex={xmPagination.endIndex}
              page={xmPagination.page}
              totalPages={xmPagination.totalPages}
              onPageChange={xmPagination.setPage}
              label="crossmatch"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium whitespace-nowrap">
                    No. XM / Permintaan
                  </th>
                  <th className="py-3 px-3 text-left font-medium">Pasien (ABO/Rh)</th>
                  <th className="py-3 px-3 text-left font-medium">Kantong Donor</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">Pemenuhan</th>
                  <th className="py-3 px-2 text-center font-medium">M/m/AK/DCT</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">Jam Minta</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">Jam Cross</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">
                    Selesai Cross
                  </th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">
                    Tgl / Jam Keluar
                  </th>
                  <th className="py-3 px-3 text-left font-medium">Hasil</th>
                  <th className="py-3 px-3 text-left font-medium">Pemeriksa</th>
                  <th className="py-3 px-4 text-right font-medium">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {xmPagination.visibleItems.map((xm) => {
                  const res = crossmatchResultMeta(xm.hasil);
                  const bag = bagMap.get(xm.bagId);
                  const req = reqMap.get(xm.requestId);
                  const linkedIssue = issueByXmId.get(xm.id);
                  const stats = fulfillmentByReqId.get(xm.requestId);
                  const readyToIssue = xm.hasil === 'cocok' && bag?.status === 'reserved';
                  const canCancelReturn =
                    canEdit &&
                    (readyToIssue || (xm.hasil === 'konfirmasi' && bag?.status !== 'keluar'));
                  const rowMismatch = getBloodGroupMismatchInfo(
                    xm.golDonor,
                    xm.rhDonor,
                    xm.golPasien,
                    xm.rhPasien,
                    xm.komponen,
                    configMap.get(xm.komponen)
                  );

                  return (
                    <tr key={xm.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-medium text-slate-900">
                          {xm.nomorCrossmatch}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-600">
                          <span>{xm.nomorPermintaan}</span>
                          {(xm.nomorFormulir || req?.nomorFormulir) && (
                            <span>· Form: {xm.nomorFormulir || req?.nomorFormulir}</span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {formatShortDate(xm.tanggalUji)}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900 whitespace-nowrap">
                          {xm.namaPasien}
                        </div>
                        <div className="text-xs text-slate-500 whitespace-nowrap">
                          <span className="font-mono">{xm.noRm}</span>
                          {(xm.tanggalLahirPasien || req?.tanggalLahirPasien) && (
                            <span className="font-mono">
                              {' '}· Lahir {formatShortDate(xm.tanggalLahirPasien || req?.tanggalLahirPasien || '')}
                            </span>
                          )}{' '}
                          ·{' '}
                          <span className="inline-block px-1.5 py-0.5 rounded bg-yellow-300 font-bold text-red-600">
                            {xm.golPasien}
                            {xm.rhPasien}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono text-slate-900">{xm.nomorKantong}</div>
                        <div className="text-xs text-slate-500">
                          {componentLabel(xm.komponen)} ·{' '}
                          <span className="inline-block px-1.5 py-0.5 rounded bg-yellow-300 font-bold text-red-600">
                            {xm.golDonor}
                            {xm.rhDonor}
                          </span>{' '}
                          · {xm.metode === 'gel_test' ? 'Gel' : 'Tube'}
                        </div>
                        {rowMismatch.isDifferent && (
                          <div
                            className={`text-[11px] mt-0.5 flex items-center gap-1 ${
                              rowMismatch.severity === 'critical'
                                ? 'text-red-700 font-semibold'
                                : 'text-amber-700 font-medium'
                            }`}
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>
                              {rowMismatch.severity === 'critical'
                                ? `Tidak cocok (${xm.golDonor}${xm.rhDonor} → ${xm.golPasien}${xm.rhPasien})`
                                : `Beda gol. (${xm.golDonor}${xm.rhDonor} → ${xm.golPasien}${xm.rhPasien})`}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs whitespace-nowrap">
                        {req ? (
                          <div>
                            <span className="font-semibold text-slate-900">
                              {req.jumlahTerpenuhi}/{req.jumlahDiminta}
                            </span>
                            {stats && stats.reservedCount > 0 && (
                              <span className="block text-[10px] text-sky-700">
                                +{stats.reservedCount} siap
                              </span>
                            )}
                          </div>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="py-3 px-2 text-center font-mono text-xs text-slate-700 whitespace-nowrap">
                        {xm.mayor}/{xm.minor}/{xm.autokontrol}/{xm.dctIat}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {req?.jamPermintaan || '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {xm.jamMulaiCross || '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {xm.jamSelesaiCross || '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-emerald-700 whitespace-nowrap">
                        {linkedIssue ? (
                          <>
                            <div>{formatShortDate(linkedIssue.tanggalKeluar)}</div>
                            <div className="font-semibold">{linkedIssue.jamKeluar || '-'}</div>
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className={`py-3 px-3 text-xs whitespace-nowrap ${res.colorClass}`}>
                        {res.label}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">
                        {xm.pemeriksa}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewXm(xm)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            Preview
                          </button>
                          {canEdit && xm.hasil !== 'dibatalkan' && (
                            <button
                              type="button"
                              onClick={() => openEditModal(xm)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPhotoXm(xm)}
                            title="Upload / lihat foto hasil cross, golongan darah & screening"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-800 border border-sky-200 bg-sky-50 hover:bg-sky-100 rounded-md cursor-pointer"
                          >
                            <Camera className="w-3 h-3" />
                            Foto
                          </button>
                          {readyToIssue && canEdit ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onProceedToIssue(xm.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer"
                              >
                                <ArrowRightFromLine className="w-3 h-3" />
                                Keluarkan
                              </button>
                              <button
                                type="button"
                                onClick={() => openCancelModal(xm)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-red-50 hover:text-red-700 hover:border-red-200 rounded-md cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Batal
                              </button>
                            </>
                          ) : canCancelReturn ? (
                            <button
                              type="button"
                              onClick={() => openCancelModal(xm)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 hover:bg-red-50 hover:text-red-700 rounded-md cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Batalkan
                            </button>
                          ) : null}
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
      {previewXm && (
        <RequestSummaryPreviewModal
          title="Preview Crossmatch (Semua Kantong)"
          request={reqMap.get(previewXm.requestId) || null}
          nomorPermintaanFallback={previewXm.nomorPermintaan}
          crossmatches={crossmatches}
          issues={issues}
          cancellations={cancellations}
          bags={bags}
          canEdit={canEdit}
          onClose={() => setPreviewXm(null)}
          onProceedToIssue={onProceedToIssue}
          onCancelBag={(params) => {
            setPreviewXm(null);
            setCancelTarget({
              sumberBatal: params.bag?.status === 'keluar' ? 'pengeluaran' : 'crossmatch',
              ...params,
            });
          }}
        />
      )}

      {/* Modal: New Crossmatch */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-red-700" />
                <h3 className="text-base font-semibold text-slate-900">
                  {editingXm
                    ? `Edit Hasil Crossmatch (${editingXm.nomorCrossmatch})`
                    : 'Input Hasil Uji Silang Serasi (Crossmatch)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingXm(null);
                  setSuccessMsg(null);
                  setSessionSavedCount(0);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form ref={formScrollRef} onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-4">
              {successMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
                  {successMsg}
                </div>
              )}
              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {errorMsg}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pilih Permintaan Ruangan *
                </label>
                <select
                  required
                  disabled={Boolean(editingXm)}
                  value={requestId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setRequestId(id);
                    const req = activeRequests.find((r) => r.id === id);
                    if (req) {
                      setGolPasien(req.golonganDarah === 'BELUM' ? 'O' : req.golonganDarah);
                      setRhPasien(req.rhesus === 'BELUM' ? '+' : req.rhesus);
                      setTanggalLahirPasien(req.tanggalLahirPasien || '');
                      setNomorFormulir(req.nomorFormulir || '');
                    } else {
                      setTanggalLahirPasien('');
                      setNomorFormulir('');
                    }
                    setBagId('');
                    setSuccessMsg(null);
                    setSessionSavedCount(0);
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-600"
                >
                  <option value="">-- Pilih pasien / permintaan --</option>
                  {editingXm && selectedRequest && !activeRequests.some((r) => r.id === selectedRequest.id) && (
                    <option value={selectedRequest.id}>
                      {selectedRequest.nomorPermintaan} · {selectedRequest.namaPasien} ({selectedRequest.ruangan})
                    </option>
                  )}
                  {editingXm && !selectedRequest && (
                    <option value={editingXm.requestId}>
                      {editingXm.nomorPermintaan} · {editingXm.namaPasien} ({editingXm.noRm})
                    </option>
                  )}
                  {activeRequests.map((r) => {
                    const st = fulfillmentByReqId.get(r.id);
                    return (
                      <option key={r.id} value={r.id}>
                        {r.nomorPermintaan} · {r.namaPasien} ({r.ruangan}) ·{' '}
                        {componentLabel(r.komponen)} {r.golonganDarah}
                        {r.rhesus === 'BELUM' ? '' : r.rhesus} [
                        {st ? `${st.issuedCount} keluar, ${st.reservedCount} siap` : '0'}/
                        {r.jumlahDiminta} ktg] [{r.sifat.toUpperCase()}]
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    No. Permintaan
                  </label>
                  <input
                    readOnly
                    value={editingXm ? editingXm.nomorPermintaan : selectedRequest?.nomorPermintaan || '-'}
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

              {/* Fulfillment Progress Tracker for Selected Request */}
              {selectedRequest && (() => {
                const stats = fulfillmentByReqId.get(selectedRequest.id);
                const totalGivenOrReady = (stats?.issuedCount || 0) + (stats?.reservedCount || 0);
                const remaining = Math.max(0, selectedRequest.jumlahDiminta - totalGivenOrReady);
                return (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        Pemenuhan Kantong Permintaan {selectedRequest.nomorPermintaan}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {totalGivenOrReady} / {selectedRequest.jumlahDiminta} kantong
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2 bg-white border border-slate-200 rounded-md">
                        <span className="text-[11px] text-slate-500 block">Diminta</span>
                        <strong className="font-mono text-sm text-slate-900">
                          {selectedRequest.jumlahDiminta}
                        </strong>
                      </div>
                      <div className="p-2 bg-white border border-slate-200 rounded-md">
                        <span className="text-[11px] text-slate-500 block">
                          Sudah Diberikan / Siap
                        </span>
                        <strong className="font-mono text-sm text-emerald-700">
                          {stats?.issuedCount || 0} keluar · {stats?.reservedCount || 0} siap
                        </strong>
                      </div>
                      <div className="p-2 bg-white border border-slate-200 rounded-md">
                        <span className="text-[11px] text-slate-500 block">Sisa Kekurangan</span>
                        <strong
                          className={`font-mono text-sm ${
                            remaining > 0 ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {remaining} kantong
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pasien / No. RM
                  </label>
                  <input
                    readOnly
                    value={
                      editingXm
                        ? `${editingXm.namaPasien} (${editingXm.noRm})`
                        : selectedRequest
                          ? `${selectedRequest.namaPasien} (${selectedRequest.noRm})`
                          : '-'
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-100 text-slate-700"
                  />
                </div>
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
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Konfirmasi Gol Pasien
                  </label>
                  <select
                    value={golPasien}
                    onChange={(e) => setGolPasien(e.target.value as BloodGroup)}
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Rh Pasien</label>
                  <select
                    value={rhPasien}
                    onChange={(e) => setRhPasien(e.target.value as Rhesus)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {RHESUS_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Metode</label>
                  <select
                    value={metode}
                    onChange={(e) => setMetode(e.target.value as CrossmatchMethod)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="gel_test">Gel Test</option>
                    <option value="tube_test">Tube Test</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Skrining Antibodi
                  </label>
                  <select
                    value={skriningAntibodi}
                    onChange={(e) => setSkriningAntibodi(e.target.value as AntibodyScreen)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="negatif">Negatif</option>
                    <option value="positif">Positif</option>
                    <option value="belum">Belum</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Pilih Kantong Darah Donor
                    {selectedRequest
                      ? ` (${componentLabel(selectedRequest.komponen)} ${
                          includeCompatibleGroups
                            ? allowedDonorGroups.join('/')
                            : `${golPasien}${rhPasien}`
                        } · urutan FEFO)`
                      : ''}{' '}
                    *
                  </label>
                  {!editingXm && selectedRequest && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeCompatibleGroups}
                        onChange={(e) => setIncludeCompatibleGroups(e.target.checked)}
                        className="accent-red-700 cursor-pointer"
                      />
                      Sertakan golongan kompatibel lain sesuai Master Komponen
                    </label>
                  )}
                </div>
                <select
                  required
                  value={bagId}
                  disabled={Boolean(editingXm) || !selectedRequest || eligibleBags.length === 0}
                  onChange={(e) => setBagId(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-600"
                >
                  {editingXm ? (
                    <option value={editingXm.bagId}>
                      {editingXm.nomorKantong} · {componentLabel(editingXm.komponen)}{' '}
                      {editingXm.golDonor}
                      {editingXm.rhDonor}
                    </option>
                  ) : (
                    <>
                      <option value="">
                        {!selectedRequest
                          ? '-- Pilih permintaan pasien terlebih dahulu --'
                          : eligibleBags.length === 0
                            ? `-- Tidak ada stok ${componentLabel(selectedRequest.komponen)} ${
                                includeCompatibleGroups ? 'yang kompatibel' : `${golPasien}${rhPasien}`
                              } tersedia --`
                            : `-- Pilih kantong ${componentLabel(selectedRequest.komponen)} (${eligibleBags.length} tersedia) --`}
                      </option>
                      {eligibleBags.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.nomorKantong} · {componentLabel(b.komponen)} {b.golonganDarah}
                          {b.rhesus} · {b.volumeMl} mL · Exp {formatShortDate(b.tanggalExpired)}
                          {b.golonganDarah !== golPasien || b.rhesus !== rhPasien
                            ? ' [Kompatibel Alternatif]'
                            : ''}
                        </option>
                      ))}
                    </>
                  )}
                </select>
                {!editingXm && selectedRequest && eligibleBags.length === 0 && (
                  <p className="text-xs text-amber-700 mt-1.5 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Stok tersedia (non-reaktif) untuk komponen{' '}
                      <strong>{componentLabel(selectedRequest.komponen)}</strong>{' '}
                      {includeCompatibleGroups ? (
                        <>
                          dengan aturan kompatibel (
                          <strong>{allowedDonorGroups.join(', ') || '-'}</strong>)
                        </>
                      ) : (
                        <>
                          golongan{' '}
                          <strong>
                            {golPasien}
                            {rhPasien}
                          </strong>
                        </>
                      )}{' '}
                      sedang kosong.
                    </span>
                  </p>
                )}
              </div>

              {/* Blood group mismatch warning */}
              {mismatchInfo && mismatchInfo.isDifferent && (
                <div
                  role="alert"
                  className={`p-3.5 rounded-lg border text-xs space-y-2 ${
                    mismatchInfo.severity === 'critical'
                      ? 'bg-red-50 border-red-300 text-red-900'
                      : 'bg-amber-50 border-amber-300 text-amber-950'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        mismatchInfo.severity === 'critical' ? 'text-red-700' : 'text-amber-700'
                      }`}
                    />
                    <div className="space-y-0.5">
                      <p className="font-semibold">{mismatchInfo.title}</p>
                      <p className="leading-relaxed">{mismatchInfo.description}</p>
                    </div>
                  </div>
                  {mismatchInfo.severity === 'critical' && hasil === 'cocok' && (
                    <label className="flex items-start gap-2 pt-1.5 border-t border-red-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={mismatchConfirmed}
                        onChange={(e) => setMismatchConfirmedKey(e.target.checked ? mismatchKey : null)}
                        className="mt-0.5 accent-red-700"
                      />
                      <span className="font-medium">
                        Saya memahami perbedaan golongan/Rhesus ini dan telah memverifikasi secara
                        klinis bersama dokter penanggung jawab.
                      </span>
                    </label>
                  )}
                </div>
              )}

              {mismatchInfo && !mismatchInfo.isDifferent && (
                <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  {mismatchInfo.title} ({mismatchInfo.description})
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mayor</label>
                  <select
                    value={mayor}
                    onChange={(e) => setMayor(e.target.value as Agglutination)}
                    className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md"
                  >
                    {AGGLUTINATION_OPTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Minor</label>
                  <select
                    value={minor}
                    onChange={(e) => setMinor(e.target.value as Agglutination)}
                    className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md"
                  >
                    {AGGLUTINATION_OPTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Autokontrol
                  </label>
                  <select
                    value={autokontrol}
                    onChange={(e) => setAutokontrol(e.target.value as Agglutination)}
                    className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md"
                  >
                    {AGGLUTINATION_OPTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">DCT / IAT</label>
                  <select
                    value={dctIat}
                    onChange={(e) => setDctIat(e.target.value as Agglutination)}
                    className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md"
                  >
                    {AGGLUTINATION_OPTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Crossmatch *
                  </label>
                  <DateInput
                    required
                    value={tanggalUji}
                    onChange={setTanggalUji}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jam Mulai Cross *
                  </label>
                  <input
                    type="time"
                    required
                    value={jamMulaiCross}
                    onChange={(e) => setJamMulaiCross(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jam Selesai Cross *
                  </label>
                  <input
                    type="time"
                    required
                    value={jamSelesaiCross}
                    onChange={(e) => setJamSelesaiCross(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                  {calcDurationLabel(jamMulaiCross, jamSelesaiCross) && (
                    <p className="text-[11px] text-slate-500 mt-1 font-mono">
                      Durasi uji: {calcDurationLabel(jamMulaiCross, jamSelesaiCross)}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kesimpulan Akhir *
                  </label>
                  <select
                    value={hasil}
                    onChange={(e) => setHasil(e.target.value as CrossmatchResult)}
                    className="w-full px-3 py-2 text-sm font-semibold border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="cocok">Cocok (Kompatibel)</option>
                    <option value="tidak_cocok">Tidak Cocok (Inkompatibel)</option>
                    <option value="konfirmasi">Perlu Konfirmasi</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pemeriksa (TPD) *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={pemeriksa}
                    onChange={(e) => setPemeriksa(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Verifikator
                  </label>
                  <input
                    maxLength={100}
                    value={verifikator}
                    onChange={(e) => setVerifikator(e.target.value)}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                <input
                  maxLength={500}
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <div className="text-xs text-slate-500">
                  {!editingXm && selectedRequest && selectedRequest.jumlahDiminta > 1 && (() => {
                    const stats = fulfillmentByReqId.get(selectedRequest.id);
                    const totalDone = (stats?.issuedCount || 0) + (stats?.reservedCount || 0);
                    const rem = Math.max(0, selectedRequest.jumlahDiminta - totalDone);
                    return rem > 0 ? (
                      <span>
                        Progress: <strong className="font-mono text-slate-900">{totalDone}/{selectedRequest.jumlahDiminta}</strong> kantong (sisa {rem})
                      </span>
                    ) : (
                      <span className="text-emerald-700 font-medium">
                        Semua {selectedRequest.jumlahDiminta} kantong sudah terpenuhi
                      </span>
                    );
                  })()}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setModalOpen(false);
                      setEditingXm(null);
                      setSuccessMsg(null);
                      setSessionSavedCount(0);
                    }}
                    className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    {sessionSavedCount > 0 ? 'Selesai & Tutup' : 'Batal'}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    {saving
                      ? 'Menyimpan...'
                      : editingXm
                        ? 'Simpan Perubahan'
                        : selectedRequest && selectedRequest.jumlahDiminta > 1 && (() => {
                            const stats = fulfillmentByReqId.get(selectedRequest.id);
                            const totalDone = (stats?.issuedCount || 0) + (stats?.reservedCount || 0);
                            const nextRem = selectedRequest.jumlahDiminta - (totalDone + (hasil === 'cocok' ? 1 : 0));
                            return nextRem > 0;
                          })()
                          ? 'Simpan & Lanjut Kantong Berikutnya'
                          : 'Simpan Hasil Crossmatch'}
                  </button>
                </div>
              </div>

              {/* Already-crossmatched bags list at bottom of modal */}
              {selectedRequest && (() => {
                const stats = fulfillmentByReqId.get(selectedRequest.id);
                const linked = stats?.linkedCrosses || [];
                const activeCount = (stats?.issuedCount || 0) + (stats?.reservedCount || 0);
                const missingSlots = Math.max(0, selectedRequest.jumlahDiminta - activeCount);
                return (
                  <div className="pt-4 border-t border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-slate-900">
                        Daftar Kantong yang Sudah Di-Cross ({activeCount} / {selectedRequest.jumlahDiminta} kantong)
                      </h4>
                      <span className="text-[11px] text-slate-500 font-mono">
                        No. Permintaan: {selectedRequest.nomorPermintaan}
                      </span>
                    </div>
                    <div className="border border-slate-200 rounded-lg overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-2.5 text-center font-medium w-8">No</th>
                            <th className="py-2 px-3 text-left font-medium whitespace-nowrap">No. Kantong</th>
                            <th className="py-2 px-3 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">Gol/Rh</th>
                            <th className="py-2 px-2.5 text-center font-medium whitespace-nowrap">M/m/AK/DCT</th>
                            <th className="py-2 px-3 text-left font-medium whitespace-nowrap">Hasil / Status</th>
                            <th className="py-2 px-3 text-left font-medium whitespace-nowrap">Pemeriksa</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {linked.map((x, idx) => {
                            const bStatus = bagMap.get(x.bagId)?.status;
                            const resMeta = crossmatchResultMeta(x.hasil);
                            const statusLabel =
                              x.hasil === 'dibatalkan'
                                ? 'Batal'
                                : bStatus === 'keluar'
                                  ? 'Sudah Keluar'
                                  : bStatus === 'reserved'
                                    ? 'Cocok (Siap)'
                                    : resMeta.label;
                            return (
                              <tr key={x.id} className="bg-white">
                                <td className="py-2 px-2.5 text-center font-mono text-slate-500">
                                  {idx + 1}
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap">
                                  <div className="font-mono font-medium text-slate-900">
                                    {x.nomorKantong}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {componentLabel(x.komponen)} · {x.jamMulaiCross || '-'}–{x.jamSelesaiCross || '-'}
                                  </div>
                                </td>
                                <td className="py-2 px-3 font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                                  {x.golDonor}
                                  {x.rhDonor}
                                </td>
                                <td className="py-2 px-2.5 text-center font-mono text-slate-700 whitespace-nowrap">
                                  {x.mayor}/{x.minor}/{x.autokontrol}/{x.dctIat}
                                </td>
                                <td className={`py-2 px-3 whitespace-nowrap font-medium ${resMeta.colorClass}`}>
                                  {statusLabel}
                                </td>
                                <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                                  {x.pemeriksa}
                                </td>
                              </tr>
                            );
                          })}
                          {Array.from({ length: missingSlots }).map((_, i) => (
                            <tr key={`empty-slot-${i}`} className="bg-slate-50/70">
                              <td className="py-2 px-2.5 text-center font-mono text-slate-400">
                                {linked.length + i + 1}
                              </td>
                              <td colSpan={5} className="py-2 px-3 text-slate-400 italic">
                                Belum di-crossmatch (slot kantong ke-{activeCount + i + 1} dari {selectedRequest.jumlahDiminta})
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </form>
          </div>
        </div>
      )}

      {/* Modal: Shared Cancel & Return Blood Modal */}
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

      {/* Modal: Upload / Preview Crossmatch, Blood Group & Screening Photos */}
      {photoXm && (
        <LabAttachmentModal
          title="Foto Hasil Crossmatch, Golongan & Screening"
          subtitle={`${photoXm.nomorCrossmatch} · ${photoXm.namaPasien} (RM ${photoXm.noRm}) · Kantong ${photoXm.nomorKantong}`}
          ownerType="crossmatch"
          ownerId={photoXm.id}
          noRm={photoXm.noRm}
          namaPasien={photoXm.namaPasien}
          categories={['foto_cross', 'foto_golongan', 'foto_screening']}
          uid={uid}
          staffName={staffName}
          canEdit={canEdit}
          onClose={() => setPhotoXm(null)}
        />
      )}
    </div>
  );
}
