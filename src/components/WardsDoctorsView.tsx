import { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import { Building2, Pencil, Plus, Search, Stethoscope, Trash2, X } from 'lucide-react';
import type { DoctorRecord, WardRecord } from '../types/bloodBank';
import { HOSPITAL_WARDS } from '../types/bloodBank';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, extractFriendlyError, refDocId } from '../lib/utils';

interface WardsDoctorsViewProps {
  wards: WardRecord[];
  doctors: DoctorRecord[];
  uid: string;
  canEdit: boolean;
  onRefresh: () => Promise<void>;
}

export function WardsDoctorsView({
  wards,
  doctors,
  uid,
  canEdit,
  onRefresh,
}: WardsDoctorsViewProps) {
  const [subTab, setSubTab] = useState<'ruangan' | 'dokter'>('ruangan');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [seedingWards, setSeedingWards] = useState(false);

  // Ward modal
  const [wardModalOpen, setWardModalOpen] = useState(false);
  const [editingWard, setEditingWard] = useState<WardRecord | null>(null);
  const [wardNama, setWardNama] = useState('');
  const [wardKode, setWardKode] = useState('');
  const [wardSaving, setWardSaving] = useState(false);
  const [wardError, setWardError] = useState<string | null>(null);

  // Doctor modal
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [editingDoctor, setEditingDoctor] = useState<DoctorRecord | null>(null);
  const [docNama, setDocNama] = useState('');
  const [docSpesialis, setDocSpesialis] = useState('');
  const [docSaving, setDocSaving] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<
    { type: 'ruangan'; item: WardRecord } | { type: 'dokter'; item: DoctorRecord } | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const filteredWards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return wards.filter(
      (w) =>
        !q || w.nama.toLowerCase().includes(q) || w.kode.toLowerCase().includes(q)
    );
  }, [wards, search]);

  const filteredDoctors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return doctors.filter(
      (d) =>
        !q || d.nama.toLowerCase().includes(q) || d.spesialis.toLowerCase().includes(q)
    );
  }, [doctors, search]);

  const wardPagination = useTablePagination(filteredWards, 10);
  const doctorPagination = useTablePagination(filteredDoctors, 10);

  const openAddWard = () => {
    setEditingWard(null);
    setWardNama('');
    setWardKode('');
    setWardError(null);
    setWardModalOpen(true);
  };

  const openEditWard = (w: WardRecord) => {
    setEditingWard(w);
    setWardNama(w.nama);
    setWardKode(w.kode);
    setWardError(null);
    setWardModalOpen(true);
  };

  const handleSaveWard = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedNama = clampStr(wardNama, 80);
    const cleanedKode = clampStr(wardKode.toUpperCase(), 24);
    if (!cleanedNama) {
      setWardError('Nama ruangan wajib diisi.');
      return;
    }
    const dup = wards.find(
      (w) =>
        w.id !== editingWard?.id &&
        w.nama.trim().toLowerCase() === cleanedNama.toLowerCase()
    );
    if (dup) {
      setWardError(`Ruangan "${dup.nama}" sudah terdaftar.`);
      return;
    }

    setWardSaving(true);
    setWardError(null);
    setNotice(null);
    try {
      if (editingWard) {
        await updateDoc(doc(db, 'wards', editingWard.id), {
          nama: cleanedNama,
          kode: cleanedKode,
          updatedAt: serverTimestamp(),
        });
        setNotice(`Ruangan "${cleanedNama}" berhasil diperbarui.`);
      } else {
        const id = refDocId('ward', cleanedNama);
        await setDoc(doc(db, 'wards', id), {
          nama: cleanedNama,
          kode: cleanedKode,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Ruangan "${cleanedNama}" berhasil ditambahkan.`);
      }
      setWardModalOpen(false);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'wards');
      } catch (wrapped) {
        setWardError(extractFriendlyError(wrapped));
      }
    } finally {
      setWardSaving(false);
    }
  };

  const handleSeedDefaultWards = async () => {
    setSeedingWards(true);
    setNotice(null);
    try {
      const batch = writeBatch(db);
      for (const nama of HOSPITAL_WARDS) {
        const id = refDocId('ward', nama);
        batch.set(doc(db, 'wards', id), {
          nama: clampStr(nama, 80),
          kode: clampStr(nama.split(' ')[0].replace(/[^A-Za-z0-9]/g, '').toUpperCase(), 12),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setNotice('Daftar ruangan standar rumah sakit berhasil dimuat ke database.');
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'wards');
      } catch (wrapped) {
        setNotice(extractFriendlyError(wrapped));
      }
    } finally {
      setSeedingWards(false);
    }
  };

  const openAddDoctor = () => {
    setEditingDoctor(null);
    setDocNama('');
    setDocSpesialis('');
    setDocError(null);
    setDocModalOpen(true);
  };

  const openEditDoctor = (d: DoctorRecord) => {
    setEditingDoctor(d);
    setDocNama(d.nama);
    setDocSpesialis(d.spesialis);
    setDocError(null);
    setDocModalOpen(true);
  };

  const handleSaveDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedNama = clampStr(docNama, 100);
    const cleanedSpesialis = clampStr(docSpesialis, 80);
    if (!cleanedNama) {
      setDocError('Nama dokter wajib diisi.');
      return;
    }
    const dup = doctors.find(
      (d) =>
        d.id !== editingDoctor?.id &&
        d.nama.trim().toLowerCase() === cleanedNama.toLowerCase()
    );
    if (dup) {
      setDocError(`Dokter "${dup.nama}" sudah terdaftar.`);
      return;
    }

    setDocSaving(true);
    setDocError(null);
    setNotice(null);
    try {
      if (editingDoctor) {
        await updateDoc(doc(db, 'doctors', editingDoctor.id), {
          nama: cleanedNama,
          spesialis: cleanedSpesialis,
          updatedAt: serverTimestamp(),
        });
        setNotice(`Data dokter "${cleanedNama}" berhasil diperbarui.`);
      } else {
        const id = refDocId('doc', cleanedNama);
        await setDoc(doc(db, 'doctors', id), {
          nama: cleanedNama,
          spesialis: cleanedSpesialis,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Dokter "${cleanedNama}" berhasil ditambahkan.`);
      }
      setDocModalOpen(false);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'doctors');
      } catch (wrapped) {
        setDocError(extractFriendlyError(wrapped));
      }
    } finally {
      setDocSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setNotice(null);
    const colName = deleteTarget.type === 'ruangan' ? 'wards' : 'doctors';
    try {
      await deleteDoc(doc(db, colName, deleteTarget.item.id));
      setNotice(
        `${deleteTarget.type === 'ruangan' ? 'Ruangan' : 'Dokter'} "${deleteTarget.item.nama}" berhasil dihapus.`
      );
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `${colName}/${deleteTarget.item.id}`);
      } catch (wrapped) {
        setNotice(extractFriendlyError(wrapped));
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            <button
              type="button"
              onClick={() => {
                setSubTab('ruangan');
                setSearch('');
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                subTab === 'ruangan'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Daftar Ruangan ({wards.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSubTab('dokter');
                setSearch('');
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                subTab === 'dokter'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Stethoscope className="w-3.5 h-3.5" />
              Daftar Dokter ({doctors.length})
            </button>
          </div>

          {canEdit && (
            <div className="flex items-center gap-2 shrink-0">
              {subTab === 'ruangan' && wards.length === 0 && (
                <button
                  type="button"
                  disabled={seedingWards}
                  onClick={handleSeedDefaultWards}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {seedingWards ? 'Memuat...' : 'Muat Ruangan Standar'}
                </button>
              )}
              <button
                type="button"
                onClick={subTab === 'ruangan' ? openAddWard : openAddDoctor}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {subTab === 'ruangan' ? 'Tambah Ruangan' : 'Tambah Dokter'}
              </button>
            </div>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              subTab === 'ruangan'
                ? 'Cari nama atau kode ruangan...'
                : 'Cari nama dokter atau spesialis...'
            }
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
          />
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {subTab === 'ruangan' ? (
          filteredWards.length === 0 ? (
            <div className="py-14 px-6 text-center space-y-2">
              <p className="text-sm text-slate-600">
                {wards.length === 0
                  ? 'Belum ada data ruangan khusus. Form permintaan masih memakai daftar bawaan sampai Anda menambahkan ruangan di sini.'
                  : 'Tidak ada ruangan yang sesuai pencarian.'}
              </p>
              {canEdit && wards.length === 0 && (
                <p className="text-xs text-slate-500">
                  Klik <strong>Muat Ruangan Standar</strong> atau <strong>Tambah Ruangan</strong>{' '}
                  untuk mulai mengelola daftar.
                </p>
              )}
            </div>
          ) : (
            <>
              <TableRowLimitBar
                limit={wardPagination.limit}
                onLimitChange={wardPagination.setLimit}
                totalItems={wardPagination.totalItems}
                startIndex={wardPagination.startIndex}
                endIndex={wardPagination.endIndex}
                page={wardPagination.page}
                totalPages={wardPagination.totalPages}
                onPageChange={wardPagination.setPage}
                label="ruangan"
              />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 text-left font-medium">Nama Ruangan / Instalasi</th>
                    <th className="py-3 px-3 text-left font-medium">Kode Singkat</th>
                    {canEdit && <th className="py-3 px-4 text-right font-medium">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {wardPagination.visibleItems.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900">{w.nama}</td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-600">
                        {w.kode || '-'}
                      </td>
                      {canEdit && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditWard(w)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ type: 'ruangan', item: w })}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Hapus
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )
        ) : filteredDoctors.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-slate-500">
            {doctors.length === 0
              ? 'Belum ada data dokter terdaftar. Klik Tambah Dokter untuk menambahkan.'
              : 'Tidak ada dokter yang sesuai pencarian.'}
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={doctorPagination.limit}
              onLimitChange={doctorPagination.setLimit}
              totalItems={doctorPagination.totalItems}
              startIndex={doctorPagination.startIndex}
              endIndex={doctorPagination.endIndex}
              page={doctorPagination.page}
              totalPages={doctorPagination.totalPages}
              onPageChange={doctorPagination.setPage}
              label="dokter"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium">Nama Dokter</th>
                  <th className="py-3 px-3 text-left font-medium">Spesialisasi / SMF</th>
                  {canEdit && <th className="py-3 px-4 text-right font-medium">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {doctorPagination.visibleItems.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{d.nama}</td>
                    <td className="py-3 px-3 text-xs text-slate-600">{d.spesialis || '-'}</td>
                    {canEdit && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditDoctor(d)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ type: 'dokter', item: d })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            Hapus
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* Ward Add/Edit Modal */}
      {wardModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingWard ? 'Edit Ruangan / Instalasi' : 'Tambah Ruangan / Instalasi'}
              </h3>
              <button
                type="button"
                onClick={() => setWardModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveWard} className="p-6 space-y-4">
              {wardError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {wardError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Ruangan / Instalasi *
                </label>
                <input
                  required
                  maxLength={80}
                  value={wardNama}
                  onChange={(e) => setWardNama(e.target.value)}
                  placeholder="Contoh: Ruang Bougenville Lt. 6"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kode Singkat (Opsional)
                </label>
                <input
                  maxLength={24}
                  value={wardKode}
                  onChange={(e) => setWardKode(e.target.value.toUpperCase())}
                  placeholder="Contoh: BGV-6"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setWardModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={wardSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {wardSaving ? 'Menyimpan...' : 'Simpan Ruangan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Doctor Add/Edit Modal */}
      {docModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingDoctor ? 'Edit Data Dokter' : 'Tambah Dokter Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setDocModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDoctor} className="p-6 space-y-4">
              {docError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {docError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap Dokter *
                </label>
                <input
                  required
                  maxLength={100}
                  value={docNama}
                  onChange={(e) => setDocNama(e.target.value)}
                  placeholder="Contoh: dr. Budi Santoso, Sp.PD"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Spesialisasi / SMF (Opsional)
                </label>
                <input
                  maxLength={80}
                  value={docSpesialis}
                  onChange={(e) => setDocSpesialis(e.target.value)}
                  placeholder="Contoh: Penyakit Dalam"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDocModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={docSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {docSaving ? 'Menyimpan...' : 'Simpan Dokter'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Hapus {deleteTarget.type === 'ruangan' ? 'Ruangan' : 'Dokter'}
              </h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Hapus <strong className="text-slate-900">{deleteTarget.item.nama}</strong> dari
                daftar pilihan? Riwayat permintaan yang sudah tersimpan tidak akan berubah.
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
                  {deleting ? 'Menghapus...' : 'Hapus'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
