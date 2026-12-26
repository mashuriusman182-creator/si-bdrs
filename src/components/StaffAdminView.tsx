import { useCallback, useEffect, useState } from 'react';
import { TableRowLimitBar, useTablePagination } from './TableRowLimitControl';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { StaffProfile, StaffRole } from '../types/bloodBank';
import {
  ADMIN_EMAIL,
  AUTH_EMAIL_DOMAIN,
  db,
  extractFriendlyAuthError,
  handleFirestoreError,
  normalizeUsername,
  OperationType,
  provisionStaffAuthAccount,
} from '../lib/firebase';
import { extractFriendlyError } from '../lib/utils';

interface StaffAdminViewProps {
  currentUid?: string;
}

function normalizeRoleValue(role: StaffRole): 'super_admin' | 'petugas' | 'analis' | 'viewer' {
  if (role === 'super_admin' || role === 'admin') return 'super_admin';
  if (role === 'petugas') return 'petugas';
  if (role === 'analis') return 'analis';
  return 'viewer';
}

export function StaffAdminView({ currentUid }: StaffAdminViewProps) {
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);

  // Add staff modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newUnit, setNewUnit] = useState('UTDRS');
  const [newRole, setNewRole] = useState<'super_admin' | 'petugas'>('petugas');
  const [newPin, setNewPin] = useState('');
  const [newConfirmPin, setNewConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // Delete staff confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<StaffProfile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const staffPagination = useTablePagination(staffList, 10);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const q = query(collection(db, 'staff'), limit(100));
      const snap = await getDocs(q);
      const rows = snap.docs
        .map((d) => d.data() as StaffProfile)
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
      setStaffList(rows);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'staff');
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const resetAddForm = () => {
    setNewName('');
    setNewUsername('');
    setNewUnit('UTDRS');
    setNewRole('petugas');
    setNewPin('');
    setNewConfirmPin('');
    setShowPin(false);
    setAddError(null);
  };

  const handleOpenAdd = () => {
    resetAddForm();
    setSuccessMsg(null);
    setShowAddModal(true);
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setSuccessMsg(null);

    const cleanName = newName.trim();
    const normUser = normalizeUsername(newUsername).slice(0, 40);
    const cleanUnit = (newUnit.trim() || 'UTDRS').slice(0, 80);
    const cleanPin = newPin.trim();

    if (cleanName.length < 2) {
      setAddError('Nama lengkap petugas wajib diisi.');
      return;
    }
    if (normUser.length < 3) {
      setAddError('Username minimal 3 karakter (huruf kecil, angka, titik, atau garis bawah).');
      return;
    }
    if (staffList.some((s) => (s.username || s.email.split('@')[0]).toLowerCase() === normUser)) {
      setAddError('Username ini sudah ada pada daftar petugas.');
      return;
    }
    if (!/^\d{6,12}$/.test(cleanPin)) {
      setAddError('PIN harus berupa 6 sampai 12 angka.');
      return;
    }
    if (cleanPin !== newConfirmPin.trim()) {
      setAddError('Konfirmasi PIN tidak sama dengan PIN yang dimasukkan.');
      return;
    }

    setAdding(true);
    try {
      const { uid, email } = await provisionStaffAuthAccount(normUser, cleanPin);
      const staffData: StaffProfile = {
        uid,
        displayName: cleanName.slice(0, 100),
        username: normUser,
        email: email.slice(0, 160),
        role: newRole,
        unit: cleanUnit,
      };
      try {
        await setDoc(doc(db, 'staff', uid), {
          ...staffData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `staff/${uid}`);
      }

      setShowAddModal(false);
      resetAddForm();
      setSuccessMsg(
        `Akun ${newRole === 'super_admin' ? 'Super Admin' : 'Petugas'} "${cleanName}" (@${normUser}) berhasil ditambahkan dan siap digunakan untuk masuk.`
      );
      await loadStaff();
    } catch (err) {
      setAddError(extractFriendlyAuthError(err));
    } finally {
      setAdding(false);
    }
  };

  const handleRoleChange = async (member: StaffProfile, newRole: StaffRole) => {
    setUpdatingUid(member.uid);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await updateDoc(doc(db, 'staff', member.uid), {
        role: newRole,
        updatedAt: serverTimestamp(),
      });
      setSuccessMsg(
        `Peran "${member.displayName}" diubah menjadi ${newRole === 'super_admin' ? 'Super Admin' : 'Petugas'}.`
      );
      await loadStaff();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `staff/${member.uid}`);
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteDoc(doc(db, 'staff', deleteTarget.uid));
      setSuccessMsg(
        `Petugas "${deleteTarget.displayName}" telah dihapus dan aksesnya ke database Bank Darah langsung dicabut.`
      );
      setDeleteTarget(null);
      await loadStaff();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `staff/${deleteTarget.uid}`);
      } catch (wrapped) {
        setErrorMsg(extractFriendlyError(wrapped));
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-sm text-slate-600 max-w-2xl">
          Kelola akun petugas UTDRS beserta peran aksesnya. <strong>Super Admin</strong> dapat
          mengakses seluruh menu termasuk <strong>Master Komponen</strong> dan{' '}
          <strong>Akses Petugas</strong>, sedangkan <strong>Petugas</strong> mengelola operasional
          harian Bank Darah.
        </p>
        <button
          type="button"
          onClick={handleOpenAdd}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          Tambah Petugas
        </button>
      </div>

      {successMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {successMsg}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Memuat daftar petugas...</div>
        ) : staffList.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Belum ada data petugas terdaftar. Klik <strong>Tambah Petugas</strong> untuk membuat
            akun baru.
          </div>
        ) : (
          <>
            <TableRowLimitBar
              limit={staffPagination.limit}
              onLimitChange={staffPagination.setLimit}
              totalItems={staffPagination.totalItems}
              startIndex={staffPagination.startIndex}
              endIndex={staffPagination.endIndex}
              page={staffPagination.page}
              totalPages={staffPagination.totalPages}
              onPageChange={staffPagination.setPage}
              label="petugas"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-medium">Nama Petugas</th>
                  <th className="py-3 px-3 text-left font-medium">Username / Akun</th>
                  <th className="py-3 px-3 text-left font-medium">Unit</th>
                  <th className="py-3 px-3 text-left font-medium">Peran Akses</th>
                  <th className="py-3 px-4 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffPagination.visibleItems.map((member) => {
                  const isLegacyAdmin = member.email.toLowerCase() === ADMIN_EMAIL;
                  const isSelf = Boolean(currentUid) && member.uid === currentUid;
                  const isLocked = isLegacyAdmin || isSelf;
                  const displayUser = member.username || member.email.split('@')[0];
                  const isSyntheticEmail = member.email
                    .toLowerCase()
                    .endsWith(`@${AUTH_EMAIL_DOMAIN}`);
                  const normalizedRole = normalizeRoleValue(member.role);
                  return (
                    <tr key={member.uid} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {member.displayName}
                        {isSelf && (
                          <span className="ml-2 text-[11px] font-normal text-slate-500">
                            (Akun Anda)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs font-mono text-slate-700">
                        <div>{displayUser}</div>
                        {!isSyntheticEmail && (
                          <div className="text-[11px] text-slate-400 font-sans">{member.email}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">{member.unit}</td>
                      <td className="py-3 px-3">
                        <select
                          disabled={isLocked || updatingUid === member.uid}
                          value={normalizedRole}
                          title={
                            isLegacyAdmin
                              ? 'Super Admin utama tidak dapat diubah'
                              : isSelf
                                ? 'Anda tidak dapat mengubah peran akun Anda sendiri'
                                : undefined
                          }
                          onChange={(e) => handleRoleChange(member, e.target.value as StaffRole)}
                          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white disabled:bg-slate-100 disabled:text-slate-500"
                        >
                          <option value="super_admin">Super Admin</option>
                          <option value="petugas">Petugas</option>
                          {normalizedRole === 'analis' && (
                            <option value="analis">Analis (Lama)</option>
                          )}
                          {normalizedRole === 'viewer' && (
                            <option value="viewer">Viewer (Menunggu)</option>
                          )}
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => setDeleteTarget(member)}
                          title={
                            isLocked
                              ? 'Akun sendiri / Super Admin utama tidak dapat dihapus'
                              : 'Hapus petugas dan cabut akses'
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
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

      {/* Add Staff Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Tambah Akun Petugas</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                aria-label="Tutup form tambah petugas"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddStaff} className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Buat username dan PIN untuk petugas baru. Sesi Super Admin Anda tidak akan keluar
                saat menyimpan akun baru.
              </p>

              {addError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {addError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Contoh: Siti Rahmawati"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Username *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value.toLowerCase())}
                    placeholder="siti.utdrs"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="UTDRS"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Peran Akses *
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'super_admin' | 'petugas')}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                >
                  <option value="petugas">Petugas (Operasional harian)</option>
                  <option value="super_admin">
                    Super Admin (Termasuk Master Komponen &amp; Akses Petugas)
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PIN (6–12 angka) *
                  </label>
                  <div className="relative">
                    <input
                      type={showPin ? 'text' : 'password'}
                      required
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={12}
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••••"
                      className="w-full pl-3 pr-9 py-2 text-sm font-mono tracking-widest border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                    >
                      {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ulangi PIN *
                  </label>
                  <input
                    type={showPin ? 'text' : 'password'}
                    required
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={12}
                    value={newConfirmPin}
                    onChange={(e) => setNewConfirmPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••••"
                    className="w-full px-3 py-2 text-sm font-mono tracking-widest border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={adding}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  {adding ? 'Menyimpan...' : 'Simpan Petugas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Staff Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-slate-900">Hapus Akun Petugas?</h3>
                  <p className="text-sm text-slate-600 leading-relaxed mt-1">
                    Anda akan menghapus petugas{' '}
                    <strong>{deleteTarget.displayName}</strong> (
                    <span className="font-mono text-xs">
                      {deleteTarget.username || deleteTarget.email.split('@')[0]}
                    </span>
                    ). Akses akun ini ke seluruh database Bank Darah akan{' '}
                    <strong>langsung dicabut</strong>.
                  </p>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                Catatan: Menghapus petugas di sini mencabut akses database secara instan. Untuk
                menghapus kredensial login permanen atau mengganti PIN, kelola pengguna tersebut di
                Firebase Console (Authentication).
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  {deleting ? 'Menghapus...' : 'Ya, Hapus Petugas'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
