import { useEffect, useMemo, useState } from 'react';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Camera,
  Download,
  FileHeart,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SearchCode,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AntibodyScreen,
  BloodGroup,
  BloodIssue,
  BloodRequest,
  CrossmatchRecord,
  PatientRecord,
  Rhesus,
} from '../types/bloodBank';
import { BLOOD_GROUPS, RHESUS_OPTIONS } from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  antibodyScreenMeta,
  calculateAgeFromDob,
  clampStr,
  componentLabel,
  crossmatchResultMeta,
  exportCsv,
  extractFriendlyError,
  formatShortDate,
  normalizeRm,
  patientDocIdFromRm,
  requestStatusMeta,
  todayIsoDate,
  urgencyMeta,
} from '../lib/utils';

import { LabAttachmentPanel } from './LabAttachmentPanel';
import { DateInput } from './DateInput';

interface PatientsViewProps {
  patients: PatientRecord[];
  requests: BloodRequest[];
  crossmatches: CrossmatchRecord[];
  issues: BloodIssue[];
  uid: string;
  staffName: string;
  canEdit: boolean;
  preselectedNoRm: string | null;
  onClearPreselect: () => void;
  onTraceBag: (nomorKantong: string) => void;
  onRefresh: () => Promise<void>;
}

export function PatientsView({
  patients,
  requests,
  crossmatches,
  issues,
  uid,
  staffName,
  canEdit,
  preselectedNoRm,
  onClearPreselect,
  onTraceBag,
  onRefresh,
}: PatientsViewProps) {
  const [search, setSearch] = useState('');
  const [golFilter, setGolFilter] = useState<'semua' | BloodGroup | 'BELUM'>('semua');
  const [screenFilter, setScreenFilter] = useState<'semua' | AntibodyScreen>('semua');
  const [syncing, setSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  // Add / Edit patient modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<PatientRecord | null>(null);
  const [noRm, setNoRm] = useState('');
  const [namaPasien, setNamaPasien] = useState('');
  const [tanggalLahir, setTanggalLahir] = useState('');
  const [jenisKelamin, setJenisKelamin] = useState<'L' | 'P'>('L');
  const [golonganDarah, setGolonganDarah] = useState<BloodGroup | 'BELUM'>('O');
  const [rhesus, setRhesus] = useState<Rhesus | 'BELUM'>('+');
  const [hasilScreening, setHasilScreening] = useState<AntibodyScreen>('belum');
  const [catatanScreening, setCatatanScreening] = useState('');
  const [catatanKlinis, setCatatanKlinis] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail modal
  const [detailPatient, setDetailPatient] = useState<PatientRecord | null>(null);
  const [detailTab, setDetailTab] = useState<'crossmatch' | 'permintaan' | 'transfusi' | 'lampiran'>(
    'crossmatch'
  );

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<PatientRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const patientByRm = useMemo(() => {
    const map = new Map<string, PatientRecord>();
    for (const p of patients) {
      map.set(normalizeRm(p.noRm), p);
    }
    return map;
  }, [patients]);

  // Pre-compute histories grouped by normalized No. RM
  const historyByRm = useMemo(() => {
    const reqMap = new Map<string, BloodRequest[]>();
    const xmMap = new Map<string, CrossmatchRecord[]>();
    const issMap = new Map<string, BloodIssue[]>();

    for (const r of requests) {
      const k = normalizeRm(r.noRm);
      const list = reqMap.get(k) || [];
      list.push(r);
      reqMap.set(k, list);
    }
    for (const x of crossmatches) {
      const k = normalizeRm(x.noRm);
      const list = xmMap.get(k) || [];
      list.push(x);
      xmMap.set(k, list);
    }
    for (const i of issues) {
      const k = normalizeRm(i.noRm);
      const list = issMap.get(k) || [];
      list.push(i);
      issMap.set(k, list);
    }

    return { reqMap, xmMap, issMap };
  }, [requests, crossmatches, issues]);

  // Find patients present in requests who don't have master records yet
  const unsyncedPatients = useMemo(() => {
    const map = new Map<string, BloodRequest>();
    for (const r of requests) {
      const k = normalizeRm(r.noRm);
      if (!k || patientByRm.has(k)) continue;
      if (!map.has(k)) {
        map.set(k, r);
      }
    }
    return Array.from(map.values());
  }, [requests, patientByRm]);

  useEffect(() => {
    if (preselectedNoRm) {
      const norm = normalizeRm(preselectedNoRm);
      const existing = patientByRm.get(norm);
      if (existing) {
        setDetailPatient(existing);
        setDetailTab('crossmatch');
      } else {
        setSearch(preselectedNoRm);
        setSyncFeedback(
          `Pasien dengan No. RM ${preselectedNoRm} belum terdaftar di Master Data Pasien. Anda dapat menyinkronkannya dari riwayat permintaan atau menambahkannya manual.`
        );
      }
      onClearPreselect();
    }
  }, [preselectedNoRm, patientByRm, onClearPreselect]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients
      .filter((p) => (golFilter === 'semua' ? true : p.golonganDarah === golFilter))
      .filter((p) =>
        screenFilter === 'semua' ? true : p.hasilScreeningAntibodi === screenFilter
      )
      .filter((p) => {
        if (!q) return true;
        return (
          p.noRm.toLowerCase().includes(q) ||
          p.namaPasien.toLowerCase().includes(q) ||
          p.catatanScreening.toLowerCase().includes(q) ||
          p.catatanKlinis.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.namaPasien.localeCompare(b.namaPasien));
  }, [patients, golFilter, screenFilter, search]);

  const patientPagination = useTablePagination(filtered, 10);

  const stats = useMemo(() => {
    const posScreen = patients.filter((p) => p.hasilScreeningAntibodi === 'positif').length;
    return {
      totalPatients: patients.length,
      positiveScreen: posScreen,
      totalRequests: requests.length,
      totalTransfusions: issues.length,
    };
  }, [patients, requests, issues]);

  const openCreateModal = () => {
    setEditingPatient(null);
    setNoRm('');
    setNamaPasien('');
    setTanggalLahir('');
    setJenisKelamin('L');
    setGolonganDarah('O');
    setRhesus('+');
    setHasilScreening('belum');
    setCatatanScreening('');
    setCatatanKlinis('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (p: PatientRecord) => {
    setEditingPatient(p);
    setNoRm(p.noRm);
    setNamaPasien(p.namaPasien);
    setTanggalLahir(p.tanggalLahir);
    setJenisKelamin(p.jenisKelamin);
    setGolonganDarah(p.golonganDarah);
    setRhesus(p.rhesus);
    setHasilScreening(p.hasilScreeningAntibodi);
    setCatatanScreening(p.catatanScreening);
    setCatatanKlinis(p.catatanKlinis);
    setFormError(null);
    setModalOpen(true);
  };

  const duplicateRmConflict = useMemo(() => {
    if (editingPatient) return null;
    const norm = normalizeRm(noRm);
    if (!norm) return null;
    return patientByRm.get(norm) || null;
  }, [editingPatient, noRm, patientByRm]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const normRm = normalizeRm(noRm);
    if (!normRm) {
      setFormError('Nomor Rekam Medis (No. RM) wajib diisi.');
      return;
    }
    if (!namaPasien.trim()) {
      setFormError('Nama lengkap pasien wajib diisi.');
      return;
    }
    if (!editingPatient && duplicateRmConflict) {
      setFormError(
        `No. RM ${normRm} sudah terdaftar atas nama ${duplicateRmConflict.namaPasien}.`
      );
      return;
    }

    setSaving(true);
    try {
      if (editingPatient) {
        await updateDoc(doc(db, 'patients', editingPatient.id), {
          namaPasien: clampStr(namaPasien, 120),
          tanggalLahir: clampStr(tanggalLahir, 32),
          jenisKelamin,
          golonganDarah,
          rhesus,
          hasilScreeningAntibodi: hasilScreening,
          catatanScreening: clampStr(catatanScreening, 500),
          catatanKlinis: clampStr(catatanKlinis, 500),
          updatedAt: serverTimestamp(),
        });
        if (detailPatient?.id === editingPatient.id) {
          setDetailPatient({
            ...editingPatient,
            namaPasien: clampStr(namaPasien, 120),
            tanggalLahir: clampStr(tanggalLahir, 32),
            jenisKelamin,
            golonganDarah,
            rhesus,
            hasilScreeningAntibodi: hasilScreening,
            catatanScreening: clampStr(catatanScreening, 500),
            catatanKlinis: clampStr(catatanKlinis, 500),
          });
        }
      } else {
        const patientId = patientDocIdFromRm(normRm);
        await setDoc(doc(db, 'patients', patientId), {
          noRm: clampStr(normRm, 40),
          namaPasien: clampStr(namaPasien, 120),
          tanggalLahir: clampStr(tanggalLahir, 32),
          jenisKelamin,
          golonganDarah,
          rhesus,
          hasilScreeningAntibodi: hasilScreening,
          catatanScreening: clampStr(catatanScreening, 500),
          catatanKlinis: clampStr(catatanKlinis, 500),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          editingPatient ? OperationType.UPDATE : OperationType.CREATE,
          'patients'
        );
      } catch (wrapped) {
        setFormError(extractFriendlyError(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFromRequests = async () => {
    if (unsyncedPatients.length === 0) return;
    setSyncing(true);
    setSyncFeedback(null);
    try {
      const chunkSize = 15;
      for (let i = 0; i < unsyncedPatients.length; i += chunkSize) {
        const chunk = unsyncedPatients.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const req of chunk) {
          const normRm = normalizeRm(req.noRm);
          const patientId = patientDocIdFromRm(normRm);
          const relatedXm = historyByRm.xmMap.get(normRm) || [];
          const latestScreen =
            relatedXm.find((x) => x.skriningAntibodi !== 'belum')?.skriningAntibodi || 'belum';
          batch.set(doc(db, 'patients', patientId), {
            noRm: clampStr(normRm, 40),
            namaPasien: clampStr(req.namaPasien, 120),
            tanggalLahir: '',
            jenisKelamin: req.jenisKelamin,
            golonganDarah: req.golonganDarah,
            rhesus: req.rhesus,
            hasilScreeningAntibodi: latestScreen,
            catatanScreening: '',
            catatanKlinis: clampStr(req.diagnosis || '', 500),
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      setSyncFeedback(
        `${unsyncedPatients.length} pasien berhasil disinkronkan dari riwayat permintaan darah. Lengkapi tanggal lahir jika diperlukan.`
      );
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'patients');
      } catch (wrapped) {
        setSyncFeedback(extractFriendlyError(wrapped));
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteDoc(doc(db, 'patients', deleteTarget.id));
      if (detailPatient?.id === deleteTarget.id) {
        setDetailPatient(null);
      }
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `patients/${deleteTarget.id}`);
      } catch (wrapped) {
        setDeleteError(extractFriendlyError(wrapped));
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = () => {
    exportCsv(
      `master-pasien-${todayIsoDate()}.csv`,
      [
        'No. RM',
        'Nama Pasien',
        'Tanggal Lahir',
        'JK',
        'Golongan Darah',
        'Rhesus',
        'Screening Antibodi',
        'Catatan Screening',
        'Catatan Klinis',
        'Total Permintaan',
        'Total Crossmatch',
        'Total Transfusi',
      ],
      filtered.map((p) => {
        const k = normalizeRm(p.noRm);
        return [
          p.noRm,
          p.namaPasien,
          p.tanggalLahir ? formatShortDate(p.tanggalLahir) : '-',
          p.jenisKelamin,
          p.golonganDarah,
          p.rhesus,
          p.hasilScreeningAntibodi,
          p.catatanScreening,
          p.catatanKlinis,
          (historyByRm.reqMap.get(k) || []).length,
          (historyByRm.xmMap.get(k) || []).length,
          (historyByRm.issMap.get(k) || []).length,
        ];
      })
    );
  };

  const activeRm = detailPatient ? normalizeRm(detailPatient.noRm) : '';
  const detailReqs = activeRm ? historyByRm.reqMap.get(activeRm) || [] : [];
  const detailXms = activeRm ? historyByRm.xmMap.get(activeRm) || [] : [];
  const detailIssues = activeRm ? historyByRm.issMap.get(activeRm) || [] : [];

  return (
    <div className="space-y-5">
      {/* KPI summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Total Pasien Terdaftar</p>
          <p className="text-3xl font-semibold text-slate-900 font-mono tabular-nums mt-1.5">
            {stats.totalPatients}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Screening Antibodi Positif</p>
          <p
            className={`text-3xl font-semibold font-mono tabular-nums mt-1.5 ${
              stats.positiveScreen > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {stats.positiveScreen}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Riwayat Permintaan</p>
          <p className="text-3xl font-semibold text-slate-900 font-mono tabular-nums mt-1.5">
            {stats.totalRequests}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Riwayat Transfusi / Keluar</p>
          <p className="text-3xl font-semibold text-slate-900 font-mono tabular-nums mt-1.5">
            {stats.totalTransfusions}
          </p>
        </div>
      </div>

      {/* Sync banner */}
      {canEdit && unsyncedPatients.length > 0 && (
        <div className="bg-sky-50 border border-sky-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-sky-950">
          <span>
            Ditemukan <strong>{unsyncedPatients.length} pasien</strong> pada riwayat permintaan
            darah yang belum memiliki entri di Master Data Pasien.
          </span>
          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncFromRequests}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-sky-900 bg-white border border-sky-300 hover:bg-sky-100 rounded-lg cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Menyinkronkan...' : 'Sinkronkan dari Permintaan'}
          </button>
        </div>
      )}

      {syncFeedback && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center justify-between gap-3">
          <span>{syncFeedback}</span>
          <button
            type="button"
            onClick={() => setSyncFeedback(null)}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari No. RM, nama pasien, atau catatan screening..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
            />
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
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Tambah Pasien
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <select
            value={golFilter}
            onChange={(e) => setGolFilter(e.target.value as 'semua' | BloodGroup | 'BELUM')}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="semua">Semua Golongan Darah</option>
            {BLOOD_GROUPS.map((g) => (
              <option key={g} value={g}>
                Golongan {g}
              </option>
            ))}
            <option value="BELUM">Belum Dicek</option>
          </select>
          <select
            value={screenFilter}
            onChange={(e) => setScreenFilter(e.target.value as 'semua' | AntibodyScreen)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="semua">Semua Hasil Screening</option>
            <option value="negatif">Antibodi Negatif</option>
            <option value="positif">Antibodi Positif</option>
            <option value="belum">Belum Diperiksa</option>
          </select>
        </div>
      </div>

      {/* Patient Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-slate-500">
            Belum ada data pasien yang sesuai pencarian. Tambahkan pasien baru atau sinkronkan
            dari riwayat permintaan ruangan.
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={patientPagination.limit}
              onLimitChange={patientPagination.setLimit}
              totalItems={patientPagination.totalItems}
              startIndex={patientPagination.startIndex}
              endIndex={patientPagination.endIndex}
              page={patientPagination.page}
              totalPages={patientPagination.totalPages}
              onPageChange={patientPagination.setPage}
              label="pasien"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium">No. RM</th>
                  <th className="py-3 px-3 text-left font-medium">Nama Pasien / Tgl Lahir</th>
                  <th className="py-3 px-3 text-left font-bold bg-yellow-300 text-red-600 whitespace-nowrap">Gol/Rh</th>
                  <th className="py-3 px-3 text-left font-medium">Screening Antibodi</th>
                  <th className="py-3 px-3 text-center font-medium">XM</th>
                  <th className="py-3 px-3 text-center font-medium">Permintaan</th>
                  <th className="py-3 px-3 text-center font-medium">Transfusi</th>
                  <th className="py-3 px-4 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patientPagination.visibleItems.map((p) => {
                  const k = normalizeRm(p.noRm);
                  const xmCount = (historyByRm.xmMap.get(k) || []).length;
                  const reqCount = (historyByRm.reqMap.get(k) || []).length;
                  const issCount = (historyByRm.issMap.get(k) || []).length;
                  const scrMeta = antibodyScreenMeta(p.hasilScreeningAntibodi);
                  const age = calculateAgeFromDob(p.tanggalLahir);
                  const latestXm = (historyByRm.xmMap.get(k) || [])[0];

                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {p.noRm}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900">{p.namaPasien}</div>
                        <div className="text-xs text-slate-500">
                          {p.jenisKelamin} ·{' '}
                          {p.tanggalLahir ? (
                            <>
                              <span className="font-mono">{formatShortDate(p.tanggalLahir)}</span>
                              {age !== null ? ` (${age} th)` : ''}
                            </>
                          ) : (
                            'Tgl lahir belum diisi'
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-bold bg-yellow-300 text-red-600 whitespace-nowrap">
                        {p.golonganDarah}
                        {p.rhesus === 'BELUM' ? '' : p.rhesus}
                      </td>
                      <td className="py-3 px-3 text-xs whitespace-nowrap">
                        <div className={scrMeta.colorClass}>{scrMeta.label}</div>
                        {latestXm && (
                          <div className="text-slate-500">
                            XM terakhir: {crossmatchResultMeta(latestXm.hasil).label}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-700">
                        {xmCount}
                      </td>
                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-700">
                        {reqCount}
                      </td>
                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-700">
                        {issCount}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setDetailPatient(p);
                              setDetailTab('crossmatch');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                          >
                            <FileHeart className="w-3.5 h-3.5" />
                            Riwayat
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDetailPatient(p);
                              setDetailTab('lampiran');
                            }}
                            title="Upload / lihat hasil incompatible & Coombs test"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-800 border border-sky-200 bg-sky-50 hover:bg-sky-100 rounded-md cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            Hasil Lab
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(p)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteTarget(p);
                                  setDeleteError(null);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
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

      {/* Modal: Patient History Detail */}
      {detailPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
              <div>
                <p className="text-xs font-mono text-slate-500">{detailPatient.noRm}</p>
                <h3 className="text-lg font-semibold text-slate-900">
                  {detailPatient.namaPasien}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {detailPatient.jenisKelamin === 'L' ? 'Laki-laki' : 'Perempuan'} · Tgl Lahir:{' '}
                  {detailPatient.tanggalLahir ? (
                    <>
                      <span className="font-mono">
                        {formatShortDate(detailPatient.tanggalLahir)}
                      </span>
                      {calculateAgeFromDob(detailPatient.tanggalLahir) !== null
                        ? ` (${calculateAgeFromDob(detailPatient.tanggalLahir)} th)`
                        : ''}
                    </>
                  ) : (
                    'Belum diisi'
                  )}{' '}
                  · Golongan:{' '}
                  <strong className="text-slate-900">
                    {detailPatient.golonganDarah}
                    {detailPatient.rhesus === 'BELUM' ? '' : detailPatient.rhesus}
                  </strong>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openEditModal(detailPatient)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit Data
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailPatient(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Clinical & screening summary */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs shrink-0">
              <div>
                <span className="text-slate-500 block">Status Screening Antibodi</span>
                <span className={antibodyScreenMeta(detailPatient.hasilScreeningAntibodi).colorClass}>
                  {antibodyScreenMeta(detailPatient.hasilScreeningAntibodi).label}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Catatan Screening / Identifikasi</span>
                <span className="text-slate-800">
                  {detailPatient.catatanScreening || '-'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Catatan Klinis / Reaksi Transfusi</span>
                <span className="text-slate-800">
                  {detailPatient.catatanKlinis || '-'}
                </span>
              </div>
            </div>

            {/* Tabs */}
            <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-2 shrink-0 overflow-x-auto">
              <button
                type="button"
                onClick={() => setDetailTab('crossmatch')}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  detailTab === 'crossmatch'
                    ? 'border-red-700 text-red-800'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                Crossmatch &amp; Screening ({detailXms.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('permintaan')}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  detailTab === 'permintaan'
                    ? 'border-red-700 text-red-800'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                Riwayat Permintaan ({detailReqs.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('transfusi')}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  detailTab === 'transfusi'
                    ? 'border-red-700 text-red-800'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                Riwayat Transfusi ({detailIssues.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('lampiran')}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  detailTab === 'lampiran'
                    ? 'border-red-700 text-red-800'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                Incompatible &amp; Coombs Test
              </button>
            </div>

            <div className="overflow-y-auto p-6 flex-1">
              {detailTab === 'crossmatch' && (
                <>
                  {detailXms.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-8">
                      Belum ada hasil uji silang serasi (crossmatch) untuk No. RM ini.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2 pr-3 text-left font-medium">No. XM / Tanggal</th>
                            <th className="py-2 px-2 text-left font-medium">Kantong Donor</th>
                            <th className="py-2 px-2 text-left font-medium">Screening</th>
                            <th className="py-2 px-2 text-center font-medium">Mayor/Minor/AK/DCT</th>
                            <th className="py-2 px-2 text-left font-medium">Hasil</th>
                            <th className="py-2 pl-2 text-left font-medium">Pemeriksa</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailXms.map((xm) => {
                            const res = crossmatchResultMeta(xm.hasil);
                            const scr = antibodyScreenMeta(xm.skriningAntibodi);
                            return (
                              <tr key={xm.id}>
                                <td className="py-2.5 pr-3 whitespace-nowrap">
                                  <div className="font-mono text-slate-900 font-medium">
                                    {xm.nomorCrossmatch}
                                  </div>
                                  <div className="text-slate-500 font-mono">
                                    {formatShortDate(xm.tanggalUji)}
                                  </div>
                                </td>
                                <td className="py-2.5 px-2 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDetailPatient(null);
                                      onTraceBag(xm.nomorKantong);
                                    }}
                                    className="inline-flex items-center gap-1 font-mono text-red-700 hover:underline cursor-pointer"
                                  >
                                    {xm.nomorKantong}
                                    <SearchCode className="w-3 h-3" />
                                  </button>
                                  <div className="text-slate-500">
                                    {componentLabel(xm.komponen)} {xm.golDonor}
                                    {xm.rhDonor}
                                  </div>
                                </td>
                                <td className={`py-2.5 px-2 whitespace-nowrap ${scr.colorClass}`}>
                                  {scr.label}
                                </td>
                                <td className="py-2.5 px-2 text-center font-mono whitespace-nowrap">
                                  {xm.mayor} / {xm.minor} / {xm.autokontrol} / {xm.dctIat}
                                </td>
                                <td className={`py-2.5 px-2 whitespace-nowrap ${res.colorClass}`}>
                                  {res.label}
                                </td>
                                <td className="py-2.5 pl-2 text-slate-600">{xm.pemeriksa}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}

              {detailTab === 'permintaan' && (
                <>
                  {detailReqs.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-8">
                      Belum ada riwayat permintaan darah untuk No. RM ini.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2 pr-3 text-left font-medium">No. Permintaan / Tgl</th>
                            <th className="py-2 px-2 text-left font-medium">Ruangan / Dokter</th>
                            <th className="py-2 px-2 text-left font-medium">Komponen &amp; Gol</th>
                            <th className="py-2 px-2 text-right font-medium">Hb</th>
                            <th className="py-2 px-2 text-left font-medium">Prioritas</th>
                            <th className="py-2 pl-2 text-left font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailReqs.map((r) => {
                            const st = requestStatusMeta(r.status);
                            const ug = urgencyMeta(r.sifat);
                            return (
                              <tr key={r.id}>
                                <td className="py-2.5 pr-3 whitespace-nowrap">
                                  <div className="font-mono text-slate-900 font-medium">
                                    {r.nomorPermintaan}
                                  </div>
                                  <div className="text-slate-500 font-mono">
                                    {formatShortDate(r.tanggalPermintaan)}
                                  </div>
                                </td>
                                <td className="py-2.5 px-2">
                                  <div className="text-slate-900 font-medium">{r.ruangan}</div>
                                  <div className="text-slate-500">{r.dokterPeminta}</div>
                                </td>
                                <td className="py-2.5 px-2 whitespace-nowrap">
                                  <div className="text-slate-900 font-medium">
                                    {componentLabel(r.komponen)} {r.golonganDarah}
                                    {r.rhesus === 'BELUM' ? '' : r.rhesus}
                                  </div>
                                  <div className="text-slate-500 font-mono">
                                    {r.jumlahTerpenuhi}/{r.jumlahDiminta} kantong
                                  </div>
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono">
                                  {r.kadarHb.toFixed(1)}
                                </td>
                                <td className={`py-2.5 px-2 whitespace-nowrap ${ug.colorClass}`}>
                                  {ug.label}
                                </td>
                                <td className={`py-2.5 pl-2 whitespace-nowrap ${st.colorClass}`}>
                                  {st.label}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}

              {detailTab === 'transfusi' && (
                <>
                  {detailIssues.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-8">
                      Belum ada riwayat pengeluaran / transfusi darah untuk No. RM ini.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2 pr-3 text-left font-medium">No. Keluar / Tgl</th>
                            <th className="py-2 px-2 text-left font-medium">No. Kantong</th>
                            <th className="py-2 px-2 text-left font-medium">Ruangan Tujuan</th>
                            <th className="py-2 px-2 text-right font-medium">Suhu</th>
                            <th className="py-2 px-2 text-left font-medium">Pengambil</th>
                            <th className="py-2 pl-2 text-left font-medium">Petugas UTDRS</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailIssues.map((iss) => (
                            <tr key={iss.id}>
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                <div className="font-mono text-slate-900 font-medium">
                                  {iss.nomorPengeluaran}
                                </div>
                                <div className="text-slate-500 font-mono">
                                  {formatShortDate(iss.tanggalKeluar)}
                                </div>
                              </td>
                              <td className="py-2.5 px-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailPatient(null);
                                    onTraceBag(iss.nomorKantong);
                                  }}
                                  className="inline-flex items-center gap-1 font-mono text-red-700 hover:underline cursor-pointer"
                                >
                                  {iss.nomorKantong}
                                  <SearchCode className="w-3 h-3" />
                                </button>
                                <div className="text-slate-500">
                                  {componentLabel(iss.komponen)} {iss.golonganDarah}
                                  {iss.rhesus}
                                </div>
                              </td>
                              <td className="py-2.5 px-2 text-slate-900">{iss.ruanganTujuan}</td>
                              <td className="py-2.5 px-2 text-right font-mono">
                                {iss.suhuTransport.toFixed(1)} °C
                              </td>
                              <td className="py-2.5 px-2 text-slate-700">{iss.pengambil}</td>
                              <td className="py-2.5 pl-2 text-slate-600">
                                {iss.petugasPengeluaran}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}

              {detailTab === 'lampiran' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Unggah foto hasil <strong>Incompatible</strong> atau{' '}
                    <strong>Coombs Test (DCT/IAT)</strong> yang terintegrasi dengan No. RM{' '}
                    <span className="font-mono font-semibold">{detailPatient.noRm}</span>. Seluruh
                    foto dari hasil crossmatch dengan No. RM yang sama juga tampil otomatis di sini.
                  </p>
                  <LabAttachmentPanel
                    ownerType="patient"
                    ownerId={detailPatient.id}
                    noRm={detailPatient.noRm}
                    namaPasien={detailPatient.namaPasien}
                    categories={[
                      'hasil_incompatible',
                      'hasil_coombs',
                      'foto_cross',
                      'foto_golongan',
                      'foto_screening',
                    ]}
                    queryByNoRm={true}
                    uid={uid}
                    staffName={staffName}
                    canEdit={canEdit}
                    compact={true}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Patient */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-base font-semibold text-slate-900">
                {editingPatient ? 'Edit Master Data Pasien' : 'Tambah Master Data Pasien'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="overflow-y-auto p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor Rekam Medis (No. RM) *
                  </label>
                  <input
                    required
                    disabled={Boolean(editingPatient)}
                    maxLength={40}
                    value={noRm}
                    onChange={(e) => setNoRm(e.target.value.toUpperCase())}
                    onBlur={(e) => setNoRm(normalizeRm(e.target.value))}
                    placeholder="RM-2409812"
                    className={`w-full px-3 py-2 text-sm font-mono border rounded-lg disabled:bg-slate-100 disabled:text-slate-600 ${
                      duplicateRmConflict ? 'border-red-500 text-red-800' : 'border-slate-200'
                    }`}
                  />
                  {duplicateRmConflict && (
                    <p className="text-[11px] text-red-700 mt-1 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span>No. RM sudah terdaftar ({duplicateRmConflict.namaPasien}).</span>
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Lahir
                  </label>
                  <DateInput
                    value={tanggalLahir}
                    onChange={setTanggalLahir}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700">Umur (th)</label>
                    {calculateAgeFromDob(tanggalLahir) !== null && (
                      <span className="text-[10px] font-medium text-emerald-700">Otomatis</span>
                    )}
                  </div>
                  <input
                    readOnly
                    value={
                      calculateAgeFromDob(tanggalLahir) !== null
                        ? `${calculateAgeFromDob(tanggalLahir)} th`
                        : '-'
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50 text-slate-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap Pasien *
                </label>
                <input
                  required
                  maxLength={120}
                  value={namaPasien}
                  onChange={(e) => setNamaPasien(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jenis Kelamin
                  </label>
                  <select
                    value={jenisKelamin}
                    onChange={(e) => setJenisKelamin(e.target.value as 'L' | 'P')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Golongan Darah
                  </label>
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
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hasil Screening Antibodi
                </label>
                <select
                  value={hasilScreening}
                  onChange={(e) => setHasilScreening(e.target.value as AntibodyScreen)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="belum">Belum Diperiksa</option>
                  <option value="negatif">Negatif</option>
                  <option value="positif">Positif (Perlu perhatian khusus)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan Screening / Fenotipe / Alloantibodi
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={catatanScreening}
                  onChange={(e) => setCatatanScreening(e.target.value)}
                  placeholder="Contoh: Anti-E positif, DCT +1, perlu darah antigen negatif..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan Klinis / Riwayat Reaksi Transfusi
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={catatanKlinis}
                  onChange={(e) => setCatatanKlinis(e.target.value)}
                  placeholder="Contoh: Riwayat demam/alergi transfusi sebelumnya, thalassemia mayor..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || Boolean(duplicateRmConflict)}
                  className="px-5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {saving
                    ? 'Menyimpan...'
                    : editingPatient
                      ? 'Simpan Perubahan'
                      : 'Simpan Data Pasien'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Delete Patient */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Hapus Master Data Pasien</h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {deleteError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {deleteError}
                </div>
              )}
              <p className="text-xs text-slate-600 leading-relaxed">
                Yakin ingin menghapus data induk pasien{' '}
                <strong className="text-slate-900">{deleteTarget.namaPasien}</strong> (
                <span className="font-mono">{deleteTarget.noRm}</span>)? Riwayat permintaan,
                crossmatch, dan pengeluaran darah tetap aman tersimpan di masing-masing modul.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {deleting ? 'Menghapus...' : 'Konfirmasi Hapus'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
