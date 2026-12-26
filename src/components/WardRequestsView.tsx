import { useMemo, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import {
  AlertTriangle,
  Download,
  Eye,
  FlaskConical,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type {
  BloodBag,
  BloodCancellation,
  BloodComponent,
  BloodGroup,
  BloodIssue,
  BloodRequest,
  BloodRequestType,
  CrossmatchRecord,
  DoctorRecord,
  JaminanType,
  PatientRecord,
  RequestStatus,
  RequestUrgency,
  Rhesus,
  WardRecord,
} from '../types/bloodBank';
import {
  BLOOD_COMPONENTS,
  BLOOD_GROUPS,
  BLOOD_REQUEST_TYPE_LABELS,
  BLOOD_REQUEST_TYPE_OPTIONS,
  HOSPITAL_WARDS,
  JAMINAN_OPTIONS,
  RHESUS_OPTIONS,
} from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  calculateAgeFromDob,
  clampStr,
  componentLabel,
  exportCsv,
  extractFriendlyError,
  formatShortDate,
  generateDocId,
  generateRefNumber,
  normalizeRm,
  nowTimeHHMM,
  patientDocIdFromRm,
  refDocId,
  requestStatusMeta,
  todayIsoDate,
  urgencyMeta,
} from '../lib/utils';
import { RequestSummaryPreviewModal } from './RequestSummaryPreviewModal';
import { DateInput } from './DateInput';
import { CancelBloodModal, type CancelBloodTarget } from './CancelBloodModal';

interface WardRequestsViewProps {
  requests: BloodRequest[];
  patients: PatientRecord[];
  wards: WardRecord[];
  doctors: DoctorRecord[];
  crossmatches: CrossmatchRecord[];
  issues: BloodIssue[];
  cancellations: BloodCancellation[];
  bags: BloodBag[];
  uid: string;
  staffName: string;
  canEdit: boolean;
  onStartCrossmatch: (requestId: string) => void;
  onProceedToIssue: (crossmatchId: string) => void;
  onRefresh: () => Promise<void>;
}

const STATUS_FILTERS: { id: 'semua' | RequestStatus; label: string }[] = [
  { id: 'semua', label: 'Semua' },
  { id: 'menunggu', label: 'Menunggu' },
  { id: 'proses_crossmatch', label: 'Proses Crossmatch' },
  { id: 'siap_diambil', label: 'Siap Diambil' },
  { id: 'terdistribusi', label: 'Terdistribusi' },
  { id: 'batal', label: 'Batal' },
];

export function WardRequestsView({
  requests,
  patients,
  wards,
  doctors,
  crossmatches,
  issues,
  cancellations,
  bags,
  uid,
  staffName,
  canEdit,
  onStartCrossmatch,
  onProceedToIssue,
  onRefresh,
}: WardRequestsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'semua' | RequestStatus>('semua');
  const [searchReqNo, setSearchReqNo] = useState('');
  const [searchRm, setSearchRm] = useState('');
  const [searchDate, setSearchDate] = useState('');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReq, setEditingReq] = useState<BloodRequest | null>(null);
  const [previewReq, setPreviewReq] = useState<BloodRequest | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CancelBloodTarget | null>(null);
  const [patientLookupQuery, setPatientLookupQuery] = useState('');
  const [patientLookupOpen, setPatientLookupOpen] = useState(false);
  const [patientLookupNotice, setPatientLookupNotice] = useState<string | null>(null);

  const wardOptions = useMemo(() => {
    if (wards.length > 0) return wards.map((w) => w.nama);
    return HOSPITAL_WARDS;
  }, [wards]);

  const doctorOptions = useMemo(() => doctors.map((d) => d.nama), [doctors]);

  // Inline manual add state for ward & doctor
  const [addingWard, setAddingWard] = useState(false);
  const [newWardName, setNewWardName] = useState('');
  const [savingWard, setSavingWard] = useState(false);
  const [addingDoctor, setAddingDoctor] = useState(false);
  const [newDoctorName, setNewDoctorName] = useState('');
  const [newDoctorSpec, setNewDoctorSpec] = useState('');
  const [savingDoctor, setSavingDoctor] = useState(false);

  // Form states
  const [nomorPermintaan, setNomorPermintaan] = useState(() => generateRefNumber('REQ'));
  const [ruangan, setRuangan] = useState('');
  const [dokterPeminta, setDokterPeminta] = useState('');
  const [namaPasien, setNamaPasien] = useState('');
  const [noRm, setNoRm] = useState('');
  const [jenisKelamin, setJenisKelamin] = useState<'L' | 'P'>('L');
  const [tanggalLahirPasien, setTanggalLahirPasien] = useState('');
  const [nomorFormulir, setNomorFormulir] = useState('');
  const [jaminan, setJaminan] = useState<JaminanType>('Umum');
  const [jenisPermintaan, setJenisPermintaan] = useState<BloodRequestType>('permintaan_darah');
  const [umurTahun, setUmurTahun] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [kadarHb, setKadarHb] = useState('7.0');
  const [golonganDarah, setGolonganDarah] = useState<BloodGroup | 'BELUM'>('O');
  const [rhesus, setRhesus] = useState<Rhesus | 'BELUM'>('+');
  const [komponen, setKomponen] = useState<BloodComponent>('PRC');
  const [jumlahDiminta, setJumlahDiminta] = useState('2');
  const [sifat, setSifat] = useState<RequestUrgency>('rutin');
  const [tanggalPermintaan, setTanggalPermintaan] = useState(todayIsoDate());
  const [jamPermintaan, setJamPermintaan] = useState(nowTimeHHMM());
  const [catatan, setCatatan] = useState('');
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Map linked crossmatch & issue times per requestId
  const timelineByRequest = useMemo(() => {
    const map = new Map<
      string,
      {
        crosses: CrossmatchRecord[];
        issuesList: BloodIssue[];
        jamMulaiCross: string;
        jamSelesaiCross: string;
        jamKeluar: string;
      }
    >();
    for (const r of requests) {
      const crosses = crossmatches.filter((x) => x.requestId === r.id);
      const issuesList = issues.filter((i) => i.requestId === r.id);
      const activeCross = crosses.find((x) => x.hasil !== 'dibatalkan') || crosses[0];
      const latestIssue = issuesList[0];
      map.set(r.id, {
        crosses,
        issuesList,
        jamMulaiCross: activeCross?.jamMulaiCross || '',
        jamSelesaiCross: activeCross?.jamSelesaiCross || '',
        jamKeluar: latestIssue?.jamKeluar || '',
      });
    }
    return map;
  }, [requests, crossmatches, issues]);

  // Detect uncollected / unfinished requests for the same patient
  const existingOpenRequestsForPatient = useMemo(() => {
    const normRm = normalizeRm(noRm);
    const normName = namaPasien.trim().toLowerCase();
    if (!normRm && normName.length < 3) return [];

    return requests.filter((r) => {
      if (editingReq && r.id === editingReq.id) return false;
      if (r.status === 'terdistribusi' || r.status === 'batal') return false;
      const rmMatch = normRm.length >= 2 && normalizeRm(r.noRm) === normRm;
      const nameMatch = normName.length >= 3 && r.namaPasien.trim().toLowerCase() === normName;
      return rmMatch || nameMatch;
    });
  }, [requests, noRm, namaPasien, editingReq]);

  const hasUncollectedReadyBag = useMemo(
    () =>
      existingOpenRequestsForPatient.some(
        (r) => r.status === 'siap_diambil' || r.jumlahTerpenuhi < r.jumlahDiminta
      ),
    [existingOpenRequestsForPatient]
  );

  const isNewPatientRm = useMemo(() => {
    const norm = normalizeRm(noRm);
    if (norm.length < 2) return false;
    return !patients.some((p) => normalizeRm(p.noRm) === norm);
  }, [patients, noRm]);

  const matchingMasterPatients = useMemo(() => {
    const qRaw = patientLookupQuery.trim().toLowerCase();
    const qNorm = normalizeRm(patientLookupQuery);
    const list = !qRaw
      ? patients
      : patients.filter(
          (p) =>
            p.noRm.toLowerCase().includes(qRaw) ||
            (qNorm.length > 0 && normalizeRm(p.noRm).includes(qNorm)) ||
            p.namaPasien.toLowerCase().includes(qRaw)
        );
    return list.slice(0, 12);
  }, [patients, patientLookupQuery]);

  const applyMasterPatient = (found: PatientRecord) => {
    setNamaPasien(found.namaPasien);
    setNoRm(found.noRm);
    setJenisKelamin(found.jenisKelamin);
    setTanggalLahirPasien(found.tanggalLahir || '');
    const age = calculateAgeFromDob(found.tanggalLahir);
    setUmurTahun(age !== null ? String(age) : '');
    setGolonganDarah(found.golonganDarah);
    setRhesus(found.rhesus);
    setDuplicateConfirmed(false);
    setPatientLookupQuery(`${found.noRm} — ${found.namaPasien}`);
    setPatientLookupNotice(`Data pasien ${found.noRm} (${found.namaPasien}) berhasil diisi.`);
    setPatientLookupOpen(false);
  };

  const hasActiveFilter = Boolean(
    statusFilter !== 'semua' ||
      searchReqNo.trim() ||
      searchRm.trim() ||
      searchDate ||
      search.trim()
  );

  const resetFilters = () => {
    setStatusFilter('semua');
    setSearchReqNo('');
    setSearchRm('');
    setSearchDate('');
    setSearch('');
  };

  const filtered = useMemo(() => {
    const qReq = searchReqNo.trim().toLowerCase();
    const qRmRaw = searchRm.trim().toLowerCase();
    const qRmNorm = normalizeRm(searchRm);
    const q = search.trim().toLowerCase();
    return requests
      .filter((r) => (statusFilter === 'semua' ? true : r.status === statusFilter))
      .filter((r) => {
        if (!qReq) return true;
        return (
          r.nomorPermintaan.toLowerCase().includes(qReq) ||
          (r.nomorFormulir || '').toLowerCase().includes(qReq)
        );
      })
      .filter((r) => {
        if (!qRmRaw) return true;
        return (
          r.noRm.toLowerCase().includes(qRmRaw) ||
          (qRmNorm.length > 0 && normalizeRm(r.noRm).includes(qRmNorm))
        );
      })
      .filter((r) => {
        if (!searchDate) return true;
        return r.tanggalPermintaan.slice(0, 10) === searchDate;
      })
      .filter((r) => {
        if (!q) return true;
        return (
          r.nomorPermintaan.toLowerCase().includes(q) ||
          (r.nomorFormulir || '').toLowerCase().includes(q) ||
          (r.jaminan || '').toLowerCase().includes(q) ||
          (r.jenisPermintaan ? BLOOD_REQUEST_TYPE_LABELS[r.jenisPermintaan] : '')
            .toLowerCase()
            .includes(q) ||
          r.namaPasien.toLowerCase().includes(q) ||
          r.noRm.toLowerCase().includes(q) ||
          r.ruangan.toLowerCase().includes(q) ||
          r.dokterPeminta.toLowerCase().includes(q)
        );
      });
  }, [requests, statusFilter, searchReqNo, searchRm, searchDate, search]);

  const reqPagination = useTablePagination(filtered, 10);

  const openModal = () => {
    setEditingReq(null);
    setNomorPermintaan(generateRefNumber('REQ'));
    setRuangan(wardOptions[0] || '');
    setDokterPeminta(doctorOptions[0] || '');
    setAddingWard(false);
    setNewWardName('');
    setAddingDoctor(false);
    setNewDoctorName('');
    setNewDoctorSpec('');
    setNamaPasien('');
    setNoRm('');
    setJenisKelamin('L');
    setTanggalLahirPasien('');
    setNomorFormulir('');
    setJaminan('Umum');
    setJenisPermintaan('permintaan_darah');
    setUmurTahun('');
    setDiagnosis('');
    setKadarHb('7.0');
    setGolonganDarah('O');
    setRhesus('+');
    setKomponen('PRC');
    setJumlahDiminta('2');
    setSifat('rutin');
    setTanggalPermintaan(todayIsoDate());
    setJamPermintaan(nowTimeHHMM());
    setCatatan('');
    setDuplicateConfirmed(false);
    setPatientLookupQuery('');
    setPatientLookupOpen(false);
    setPatientLookupNotice(null);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (req: BloodRequest) => {
    setEditingReq(req);
    setNomorPermintaan(req.nomorPermintaan);
    setRuangan(req.ruangan);
    setDokterPeminta(req.dokterPeminta);
    setAddingWard(false);
    setNewWardName('');
    setAddingDoctor(false);
    setNewDoctorName('');
    setNewDoctorSpec('');
    setNamaPasien(req.namaPasien);
    setNoRm(req.noRm);
    setJenisKelamin(req.jenisKelamin);
    const dob = req.tanggalLahirPasien || '';
    const ageFromDob = calculateAgeFromDob(dob);
    setTanggalLahirPasien(dob);
    setNomorFormulir(req.nomorFormulir || '');
    setJaminan(req.jaminan || 'Umum');
    setJenisPermintaan(req.jenisPermintaan || 'permintaan_darah');
    setUmurTahun(ageFromDob !== null ? String(ageFromDob) : String(req.umurTahun));
    setDiagnosis(req.diagnosis || '');
    setKadarHb(String(req.kadarHb));
    setGolonganDarah(req.golonganDarah);
    setRhesus(req.rhesus);
    setKomponen(req.komponen);
    setJumlahDiminta(String(req.jumlahDiminta));
    setSifat(req.sifat);
    setTanggalPermintaan(req.tanggalPermintaan);
    setJamPermintaan(req.jamPermintaan || '');
    setCatatan(req.catatan || '');
    setDuplicateConfirmed(true);
    setPatientLookupQuery('');
    setPatientLookupOpen(false);
    setPatientLookupNotice(null);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const handleQuickAddWard = async () => {
    const cleaned = clampStr(newWardName, 80);
    if (!cleaned) return;
    setSavingWard(true);
    setErrorMsg(null);
    try {
      const existing = wardOptions.find((w) => w.toLowerCase() === cleaned.toLowerCase());
      if (existing) {
        setRuangan(existing);
        setAddingWard(false);
        setNewWardName('');
        return;
      }
      const id = refDocId('ward', cleaned);
      await setDoc(doc(db, 'wards', id), {
        nama: cleaned,
        kode: clampStr(cleaned.split(' ')[0].replace(/[^A-Za-z0-9]/g, '').toUpperCase(), 12),
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setRuangan(cleaned);
      setAddingWard(false);
      setNewWardName('');
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'wards');
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSavingWard(false);
    }
  };

  const handleQuickAddDoctor = async () => {
    const cleaned = clampStr(newDoctorName, 100);
    if (!cleaned) return;
    setSavingDoctor(true);
    setErrorMsg(null);
    try {
      const existing = doctorOptions.find((d) => d.toLowerCase() === cleaned.toLowerCase());
      if (existing) {
        setDokterPeminta(existing);
        setAddingDoctor(false);
        setNewDoctorName('');
        setNewDoctorSpec('');
        return;
      }
      const id = refDocId('doc', cleaned);
      await setDoc(doc(db, 'doctors', id), {
        nama: cleaned,
        spesialis: clampStr(newDoctorSpec, 80),
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setDokterPeminta(cleaned);
      setAddingDoctor(false);
      setNewDoctorName('');
      setNewDoctorSpec('');
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'doctors');
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSavingDoctor(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!ruangan.trim()) {
      setErrorMsg('Pilih atau tambahkan nama ruangan terlebih dahulu.');
      return;
    }
    if (!dokterPeminta.trim()) {
      setErrorMsg('Pilih atau tambahkan nama dokter penanggung jawab terlebih dahulu.');
      return;
    }
    if (
      !editingReq &&
      existingOpenRequestsForPatient.length > 0 &&
      hasUncollectedReadyBag &&
      !duplicateConfirmed
    ) {
      setErrorMsg(
        'Pasien ini masih memiliki permintaan darah yang belum diambil/selesai. Centang konfirmasi verifikasi terlebih dahulu.'
      );
      return;
    }

    const parsedQty = Math.max(1, Math.min(50, Math.round(Number(jumlahDiminta) || 1)));
    if (editingReq && parsedQty < editingReq.jumlahTerpenuhi) {
      setErrorMsg(
        `Jumlah diminta tidak boleh kurang dari jumlah yang sudah terpenuhi (${editingReq.jumlahTerpenuhi} kantong).`
      );
      return;
    }

    setSaving(true);
    const requestId = editingReq ? editingReq.id : generateDocId('req');
    try {
      const normRm = clampStr(normalizeRm(noRm), 40);
      const cleanNama = clampStr(namaPasien, 120);
      const cleanDob = clampStr(tanggalLahirPasien, 32);
      const cleanDiag = clampStr(diagnosis, 200);

      const payload = {
        ruangan: clampStr(ruangan, 80),
        dokterPeminta: clampStr(dokterPeminta, 100),
        namaPasien: cleanNama,
        noRm: normRm,
        jenisKelamin,
        tanggalLahirPasien: cleanDob,
        nomorFormulir: clampStr(nomorFormulir, 64),
        jaminan,
        jenisPermintaan,
        umurTahun:
          calculateAgeFromDob(cleanDob) ??
          Math.max(0, Math.min(150, Math.round(Number(umurTahun) || 0))),
        diagnosis: cleanDiag,
        kadarHb: Math.max(0, Math.min(30, Number(kadarHb) || 0)),
        golonganDarah,
        rhesus,
        komponen,
        jumlahDiminta: parsedQty,
        sifat,
        tanggalPermintaan: clampStr(tanggalPermintaan, 32),
        jamPermintaan: clampStr(jamPermintaan, 16),
        catatan: clampStr(catatan, 500),
        updatedAt: serverTimestamp(),
      };

      const patientId = normRm ? patientDocIdFromRm(normRm) : '';
      let shouldCreatePatient = false;
      if (patientId && !patients.some((p) => normalizeRm(p.noRm) === normRm)) {
        const existingSnap = await getDoc(doc(db, 'patients', patientId));
        shouldCreatePatient = !existingSnap.exists();
      }

      const batch = writeBatch(db);
      if (editingReq) {
        batch.update(doc(db, 'blood_requests', editingReq.id), payload);
      } else {
        batch.set(doc(db, 'blood_requests', requestId), {
          nomorPermintaan: clampStr(nomorPermintaan, 64),
          ...payload,
          jumlahTerpenuhi: 0,
          status: 'menunggu',
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
      }

      if (shouldCreatePatient) {
        batch.set(doc(db, 'patients', patientId), {
          noRm: normRm,
          namaPasien: cleanNama,
          tanggalLahir: cleanDob,
          jenisKelamin,
          golonganDarah,
          rhesus,
          hasilScreeningAntibodi: 'belum',
          catatanScreening: '',
          catatanKlinis: clampStr(cleanDiag, 500),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setModalOpen(false);
      setEditingReq(null);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          editingReq ? OperationType.UPDATE : OperationType.CREATE,
          `blood_requests/${requestId}`
        );
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCancelRequest = (req: BloodRequest) => {
    setCancelTarget({
      sumberBatal: 'permintaan',
      request: req,
    });
  };

  const handleExport = () => {
    exportCsv(
      `permintaan-darah-${todayIsoDate()}.csv`,
      [
        'No. Permintaan',
        'No. Formulir',
        'Jenis Permintaan',
        'Jaminan',
        'Tanggal',
        'Jam Permintaan',
        'Jam Cross',
        'Jam Selesai Cross',
        'Jam Diserahkan',
        'Ruangan',
        'Pasien',
        'No. RM',
        'Tgl Lahir Pasien',
        'Gol/Rh',
        'Komponen',
        'Diminta',
        'Terpenuhi',
        'Prioritas',
        'Status',
        'Dokter Peminta',
      ],
      filtered.map((r) => {
        const tl = timelineByRequest.get(r.id);
        return [
          r.nomorPermintaan,
          r.nomorFormulir || '',
          r.jenisPermintaan ? BLOOD_REQUEST_TYPE_LABELS[r.jenisPermintaan] : 'Permintaan darah',
          r.jaminan || '',
          formatShortDate(r.tanggalPermintaan),
          r.jamPermintaan || '',
          tl?.jamMulaiCross || '',
          tl?.jamSelesaiCross || '',
          tl?.jamKeluar || '',
          r.ruangan,
          r.namaPasien,
          r.noRm,
          r.tanggalLahirPasien ? formatShortDate(r.tanggalLahirPasien) : '',
          `${r.golonganDarah}${r.rhesus === 'BELUM' ? '' : r.rhesus}`,
          r.komponen,
          r.jumlahDiminta,
          r.jumlahTerpenuhi,
          r.sifat,
          r.status,
          r.dokterPeminta,
        ];
      })
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 lg:pb-0">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === f.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 shrink-0">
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
                onClick={openModal}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Input Permintaan Baru
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              No. Permintaan
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchReqNo}
                onChange={(e) => setSearchReqNo(e.target.value)}
                placeholder="Cari No. Permintaan..."
                className="w-full pl-8 pr-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              No. Rekam Medis (RM)
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchRm}
                onChange={(e) => setSearchRm(e.target.value)}
                placeholder="Cari No. RM..."
                className="w-full pl-8 pr-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
              />
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-medium text-slate-600">
                Tanggal Permintaan
              </label>
              {searchDate && (
                <button
                  type="button"
                  onClick={() => setSearchDate('')}
                  className="text-[11px] text-red-700 hover:underline cursor-pointer"
                >
                  Hapus
                </button>
              )}
            </div>
            <DateInput
              compact
              value={searchDate}
              onChange={setSearchDate}
              placeholder="dd/mm/yyyy"
              aria-label="Filter tanggal permintaan"
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Nama / Ruangan / Lainnya
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nama pasien, dokter, jaminan..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
              />
            </div>
          </div>
        </div>

        {hasActiveFilter && (
          <div className="flex items-center justify-between gap-2 text-xs text-slate-600 pt-1 border-t border-slate-100">
            <span>
              Menampilkan <strong className="text-slate-900">{filtered.length}</strong> dari{' '}
              <strong className="text-slate-900">{requests.length}</strong> permintaan darah
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline cursor-pointer"
            >
              <X className="w-3 h-3" />
              Reset Filter
            </button>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-slate-500">
            Tidak ada permintaan darah ruangan yang sesuai filter.
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={reqPagination.limit}
              onLimitChange={reqPagination.setLimit}
              totalItems={reqPagination.totalItems}
              startIndex={reqPagination.startIndex}
              endIndex={reqPagination.endIndex}
              page={reqPagination.page}
              totalPages={reqPagination.totalPages}
              onPageChange={reqPagination.setPage}
              label="permintaan"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium whitespace-nowrap">
                    No. Permintaan / Formulir
                  </th>
                  <th className="py-3 px-3 text-left font-medium">Pasien / No. RM</th>
                  <th className="py-3 px-3 text-left font-medium">Ruangan / Dokter</th>
                  <th className="py-3 px-3 text-left font-medium whitespace-nowrap">
                    Jenis Permintaan
                  </th>
                  <th className="py-3 px-3 text-left font-medium whitespace-nowrap">Jaminan</th>
                  <th className="py-3 px-3 text-left font-medium">Kebutuhan</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">Jam Minta</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">Jam Cross</th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">
                    Selesai Cross
                  </th>
                  <th className="py-3 px-2 text-center font-medium whitespace-nowrap">
                    Diserahkan
                  </th>
                  <th className="py-3 px-3 text-left font-medium">Prioritas</th>
                  <th className="py-3 px-3 text-left font-medium">Status</th>
                  <th className="py-3 px-4 text-right font-medium">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reqPagination.visibleItems.map((req) => {
                  const st = requestStatusMeta(req.status);
                  const ug = urgencyMeta(req.sifat);
                  const active = req.status !== 'terdistribusi' && req.status !== 'batal';
                  const tl = timelineByRequest.get(req.id);

                  return (
                    <tr key={req.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono">
                          <span className="text-slate-900 font-medium">{req.nomorPermintaan}</span>
                          {req.nomorFormulir && (
                            <span className="text-[11px] text-slate-600">
                              · Form: {req.nomorFormulir}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {formatShortDate(req.tanggalPermintaan)}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900 whitespace-nowrap">
                          {req.namaPasien}
                        </div>
                        <div className="text-xs text-slate-500 whitespace-nowrap">
                          <span className="font-mono">{req.noRm}</span>
                          {req.tanggalLahirPasien && (
                            <span className="font-mono">
                              {' '}· Lahir {formatShortDate(req.tanggalLahirPasien)}
                            </span>
                          )}{' '}
                          · {req.jenisKelamin}/{req.umurTahun} th · Hb {req.kadarHb.toFixed(1)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs">
                        <div className="text-slate-900 font-medium whitespace-nowrap">
                          {req.ruangan}
                        </div>
                        <div className="text-slate-500 whitespace-nowrap">{req.dokterPeminta}</div>
                      </td>
                      <td className="py-3 px-3 text-xs whitespace-nowrap">
                        <span
                          className={
                            req.jenisPermintaan === 'coombs_tes'
                              ? 'font-medium text-sky-800'
                              : 'text-slate-800'
                          }
                        >
                          {req.jenisPermintaan
                            ? BLOOD_REQUEST_TYPE_LABELS[req.jenisPermintaan]
                            : 'Permintaan darah'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                        {req.jaminan || '-'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="font-medium text-slate-900">
                          {componentLabel(req.komponen)}
                        </span>{' '}
                        <span className="inline-block px-1.5 py-0.5 rounded bg-yellow-300 font-bold text-red-600">
                          {req.golonganDarah}
                          {req.rhesus === 'BELUM' ? '' : req.rhesus}
                        </span>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {req.jumlahTerpenuhi}/{req.jumlahDiminta} kantong
                        </div>
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {req.jamPermintaan || '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {tl?.jamMulaiCross || '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {tl?.jamSelesaiCross || '-'}
                      </td>
                      <td className="py-3 px-2 text-center font-mono tabular-nums text-xs text-emerald-700 whitespace-nowrap">
                        {tl?.jamKeluar || '-'}
                      </td>
                      <td className={`py-3 px-3 text-xs whitespace-nowrap ${ug.colorClass}`}>
                        {ug.label}
                      </td>
                      <td className={`py-3 px-3 text-xs whitespace-nowrap ${st.colorClass}`}>
                        {st.label}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewReq(req)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            Preview
                          </button>
                          {canEdit && req.status !== 'batal' && (
                            <button
                              type="button"
                              onClick={() => openEditModal(req)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          {canEdit && active && (
                            <>
                              <button
                                type="button"
                                onClick={() => onStartCrossmatch(req.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                              >
                                <FlaskConical className="w-3 h-3" />
                                Crossmatch
                              </button>
                              {req.jumlahTerpenuhi === 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleCancelRequest(req)}
                                  className="text-xs text-slate-500 hover:text-red-700 cursor-pointer ml-1"
                                >
                                  Batalkan
                                </button>
                              )}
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

      {/* Modal: Unified Preview for ONE Request Number */}
      {previewReq && (
        <RequestSummaryPreviewModal
          title="Preview Permintaan Darah (Semua Kantong)"
          request={previewReq}
          crossmatches={crossmatches}
          issues={issues}
          cancellations={cancellations}
          bags={bags}
          canEdit={canEdit}
          onClose={() => setPreviewReq(null)}
          onStartCrossmatch={onStartCrossmatch}
          onProceedToIssue={onProceedToIssue}
          onCancelBag={(params) => {
            setPreviewReq(null);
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

      {/* Modal: New Blood Request */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-base font-semibold text-slate-900">
                {editingReq ? 'Edit Permintaan Darah Ruangan' : 'Form Permintaan Darah Ruangan'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingReq(null);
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    No. Permintaan *
                  </label>
                  <input
                    required
                    disabled={Boolean(editingReq)}
                    maxLength={64}
                    value={nomorPermintaan}
                    onChange={(e) => setNomorPermintaan(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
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
                    placeholder="Contoh: FORM-BD-001"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal *
                  </label>
                  <DateInput
                    required
                    value={tanggalPermintaan}
                    onChange={setTanggalPermintaan}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jam Permintaan *
                  </label>
                  <input
                    type="time"
                    required
                    value={jamPermintaan}
                    onChange={(e) => setJamPermintaan(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prioritas *
                  </label>
                  <select
                    value={sifat}
                    onChange={(e) => setSifat(e.target.value as RequestUrgency)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="rutin">Rutin</option>
                    <option value="urgent">Urgent (&lt; 2 jam)</option>
                    <option value="cito">Cito / Emergensi</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jenis Permintaan *
                  </label>
                  <select
                    required
                    value={jenisPermintaan}
                    onChange={(e) => setJenisPermintaan(e.target.value as BloodRequestType)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {BLOOD_REQUEST_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jaminan *
                  </label>
                  <select
                    required
                    value={jaminan}
                    onChange={(e) => setJaminan(e.target.value as JaminanType)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {JAMINAN_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Ruangan & Dokter dropdown lists with inline manual add */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-700">
                      Ruangan / Instalasi *
                    </label>
                    <button
                      type="button"
                      onClick={() => setAddingWard((prev) => !prev)}
                      className="text-[11px] font-medium text-red-700 hover:underline cursor-pointer"
                    >
                      {addingWard ? 'Pilih dari daftar' : '+ Tambah Manual'}
                    </button>
                  </div>
                  {addingWard ? (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        maxLength={80}
                        value={newWardName}
                        onChange={(e) => setNewWardName(e.target.value)}
                        placeholder="Ketik nama ruangan baru..."
                        className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={savingWard || !newWardName.trim()}
                        onClick={handleQuickAddWard}
                        className="px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer shrink-0"
                      >
                        {savingWard ? '...' : 'Simpan'}
                      </button>
                    </div>
                  ) : (
                    <select
                      required
                      value={ruangan}
                      onChange={(e) => setRuangan(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">-- Pilih ruangan --</option>
                      {wardOptions.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                      {ruangan && !wardOptions.includes(ruangan) && (
                        <option value={ruangan}>{ruangan}</option>
                      )}
                    </select>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-700">
                      Dokter Penanggung Jawab *
                    </label>
                    <button
                      type="button"
                      onClick={() => setAddingDoctor((prev) => !prev)}
                      className="text-[11px] font-medium text-red-700 hover:underline cursor-pointer"
                    >
                      {addingDoctor ? 'Pilih dari daftar' : '+ Tambah Manual'}
                    </button>
                  </div>
                  {addingDoctor ? (
                    <div className="space-y-1.5">
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          maxLength={100}
                          value={newDoctorName}
                          onChange={(e) => setNewDoctorName(e.target.value)}
                          placeholder="dr. Nama Dokter, Sp..."
                          className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                        />
                        <button
                          type="button"
                          disabled={savingDoctor || !newDoctorName.trim()}
                          onClick={handleQuickAddDoctor}
                          className="px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer shrink-0"
                        >
                          {savingDoctor ? '...' : 'Simpan'}
                        </button>
                      </div>
                      <input
                        type="text"
                        maxLength={80}
                        value={newDoctorSpec}
                        onChange={(e) => setNewDoctorSpec(e.target.value)}
                        placeholder="Spesialisasi (opsional)"
                        className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>
                  ) : (
                    <select
                      required
                      value={dokterPeminta}
                      onChange={(e) => setDokterPeminta(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">
                        {doctorOptions.length === 0
                          ? '-- Belum ada dokter (klik + Tambah Manual) --'
                          : '-- Pilih dokter penanggung jawab --'}
                      </option>
                      {doctorOptions.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                      {dokterPeminta && !doctorOptions.includes(dokterPeminta) && (
                        <option value={dokterPeminta}>{dokterPeminta}</option>
                      )}
                    </select>
                  )}
                </div>
              </div>

              {patients.length > 0 && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5 relative">
                  <label className="block text-[11px] font-medium text-slate-600">
                    Isi Otomatis dari Master Data Pasien (Opsional)
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={patientLookupQuery}
                      onFocus={() => setPatientLookupOpen(true)}
                      onBlur={() => {
                        setTimeout(() => setPatientLookupOpen(false), 150);
                      }}
                      onChange={(e) => {
                        setPatientLookupQuery(e.target.value);
                        setPatientLookupNotice(null);
                        setPatientLookupOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const qNorm = normalizeRm(patientLookupQuery);
                          const exact = patients.find((p) => normalizeRm(p.noRm) === qNorm);
                          if (exact) {
                            applyMasterPatient(exact);
                          } else if (matchingMasterPatients.length === 1) {
                            applyMasterPatient(matchingMasterPatients[0]);
                          }
                        } else if (e.key === 'Escape') {
                          setPatientLookupOpen(false);
                        }
                      }}
                      placeholder="Ketik Nomor Rekam Medis (No. RM) atau nama pasien..."
                      className="w-full pl-8 pr-8 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                    />
                    {patientLookupQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setPatientLookupQuery('');
                          setPatientLookupNotice(null);
                          setPatientLookupOpen(true);
                        }}
                        aria-label="Hapus pencarian pasien"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {patientLookupOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-slate-200 rounded-lg shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100">
                        {matchingMasterPatients.length === 0 ? (
                          <div className="px-3 py-2.5 text-xs text-slate-500">
                            No. RM tidak ditemukan di Master Data Pasien (akan otomatis ditambahkan
                            saat permintaan disimpan).
                          </div>
                        ) : (
                          matchingMasterPatients.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                applyMasterPatient(p);
                              }}
                              className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <span className="font-mono font-semibold text-slate-900">
                                  {p.noRm}
                                </span>
                                <span className="text-slate-600"> — {p.namaPasien}</span>
                                {p.tanggalLahir && (
                                  <span className="text-[11px] font-mono text-slate-400 ml-1.5">
                                    (Lahir {formatShortDate(p.tanggalLahir)})
                                  </span>
                                )}
                              </div>
                              <span className="shrink-0 inline-block px-1.5 py-0.5 rounded bg-yellow-300 font-bold text-red-600 text-[11px]">
                                {p.golonganDarah}
                                {p.rhesus === 'BELUM' ? '' : p.rhesus}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  {patientLookupNotice ? (
                    <p className="text-[11px] text-emerald-700 font-medium">
                      {patientLookupNotice}
                    </p>
                  ) : (
                    <p className="text-[10px] text-slate-500">
                      Ketik No. RM untuk mencari cepat, lalu klik pasien atau tekan Enter.
                    </p>
                  )}
                </div>
              )}

              {/* Warning: Patient still has uncollected / open requests */}
              {existingOpenRequestsForPatient.length > 0 && (
                <div
                  role="alert"
                  className={`p-3.5 rounded-lg border text-xs space-y-2 ${
                    hasUncollectedReadyBag
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-sky-50 border-sky-200 text-sky-950'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        hasUncollectedReadyBag ? 'text-amber-700' : 'text-sky-700'
                      }`}
                    />
                    <div className="space-y-1 flex-1 min-w-0">
                      <p className="font-semibold">
                        Peringatan: Pasien ini masih memiliki{' '}
                        {existingOpenRequestsForPatient.length} permintaan darah yang belum
                        selesai / belum diambil!
                      </p>
                      <ul className="space-y-1 pt-0.5">
                        {existingOpenRequestsForPatient.map((old) => (
                          <li
                            key={old.id}
                            className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px]"
                          >
                            <span className="font-semibold">{old.nomorPermintaan}</span>
                            <span>
                              ({formatShortDate(old.tanggalPermintaan)}
                              {old.jamPermintaan ? ` ${old.jamPermintaan}` : ''})
                            </span>
                            <span>· {old.ruangan}</span>
                            <span>
                              · {componentLabel(old.komponen)} {old.golonganDarah}
                              {old.rhesus === 'BELUM' ? '' : old.rhesus} ({old.jumlahTerpenuhi}/
                              {old.jumlahDiminta})
                            </span>
                            <span
                              className={`font-sans font-semibold ${
                                old.status === 'siap_diambil'
                                  ? 'text-red-700'
                                  : 'text-amber-800'
                              }`}
                            >
                              [{old.status === 'siap_diambil'
                                ? 'SIAP DIAMBIL - BELUM DIAMBIL'
                                : requestStatusMeta(old.status).label.toUpperCase()}]
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  {hasUncollectedReadyBag && (
                    <label className="flex items-start gap-2 pt-2 border-t border-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={duplicateConfirmed}
                        onChange={(e) => setDuplicateConfirmed(e.target.checked)}
                        className="mt-0.5 accent-amber-700"
                      />
                      <span className="font-medium">
                        Saya sudah memeriksa permintaan darah sebelumnya yang belum diambil dan tetap
                        ingin membuat permintaan baru untuk pasien ini.
                      </span>
                    </label>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Pasien *
                  </label>
                  <input
                    required
                    maxLength={120}
                    value={namaPasien}
                    onChange={(e) => {
                      setNamaPasien(e.target.value);
                      setDuplicateConfirmed(false);
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    No. RM *
                  </label>
                  <input
                    required
                    maxLength={40}
                    value={noRm}
                    onChange={(e) => {
                      setNoRm(e.target.value.toUpperCase());
                      setDuplicateConfirmed(false);
                    }}
                    onBlur={(e) => setNoRm(normalizeRm(e.target.value))}
                    placeholder="RM-XXXXXXX"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                  {isNewPatientRm && (
                    <p className="text-[10px] text-emerald-700 mt-1">
                      Pasien baru — otomatis disimpan ke Master Data Pasien
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">JK</label>
                  <select
                    value={jenisKelamin}
                    onChange={(e) => setJenisKelamin(e.target.value as 'L' | 'P')}
                    className="w-full px-2 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="L">L</option>
                    <option value="P">P</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Lahir Pasien
                  </label>
                  <DateInput
                    value={tanggalLahirPasien}
                    onChange={(val) => {
                      setTanggalLahirPasien(val);
                      const age = calculateAgeFromDob(val);
                      if (age !== null) {
                        setUmurTahun(String(age));
                      } else if (!val) {
                        setUmurTahun('');
                      }
                    }}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700">Umur (th)</label>
                    {calculateAgeFromDob(tanggalLahirPasien) !== null && (
                      <span className="text-[10px] font-medium text-emerald-700">Otomatis</span>
                    )}
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={150}
                    placeholder="Otomatis"
                    value={umurTahun}
                    onChange={(e) => setUmurTahun(e.target.value)}
                    className={`w-full px-3 py-2 text-sm font-mono border rounded-lg ${
                      calculateAgeFromDob(tanggalLahirPasien) !== null
                        ? 'bg-emerald-50/40 border-emerald-300 text-slate-900'
                        : 'border-slate-200'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Diagnosis / Indikasi Transfusi
                  </label>
                  <input
                    maxLength={200}
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    placeholder="Contoh: Anemia berat ec perdarahan"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hb (g/dL)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={30}
                    value={kadarHb}
                    onChange={(e) => setKadarHb(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Komponen</label>
                  <select
                    value={komponen}
                    onChange={(e) => setKomponen(e.target.value as BloodComponent)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {BLOOD_COMPONENTS.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.shortLabel} — {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Golongan</label>
                  <select
                    value={golonganDarah}
                    onChange={(e) => setGolonganDarah(e.target.value as BloodGroup | 'BELUM')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {BLOOD_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                    <option value="BELUM">Belum Dicek</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Rhesus</label>
                  <select
                    value={rhesus}
                    onChange={(e) => setRhesus(e.target.value as Rhesus | 'BELUM')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {RHESUS_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                    <option value="BELUM">Belum Dicek</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jumlah Kantong *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={jumlahDiminta}
                    onChange={(e) => setJumlahDiminta(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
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
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditingReq(null);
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
                    ? 'Menyimpan...'
                    : editingReq
                      ? 'Simpan Perubahan'
                      : 'Simpan Permintaan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
