import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Building2,
  Droplets,
  FileHeart,
  LogOut,
  Menu,
  PackagePlus,
  RefreshCw,
  SearchCode,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import {
  isSuperAdminRole,
  type ActiveTab,
  type BloodBag,
  type BloodCancellation,
  type BloodComponentConfig,
  type BloodIssue,
  type BloodRequest,
  type ColdStorageLog,
  type CrossmatchRecord,
  type DoctorRecord,
  type PatientRecord,
  type PmiReceipt,
  type PmiReferral,
  type ReagentRequest,
  type StaffProfile,
  type TransfusionReaction,
  type WardRecord,
} from './types/bloodBank';
import {
  ADMIN_EMAIL,
  auth,
  db,
  extractAuthErrorCode,
  extractFriendlyAuthError,
  handleFirestoreError,
  normalizeUsername,
  OperationType,
  testConnection,
  usernameToAuthEmail,
} from './lib/firebase';
import { seedDemoData } from './lib/demoSeed';
import { daysUntil, extractFriendlyError, mergeComponentConfigs } from './lib/utils';
import { LoginView } from './components/LoginView';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { StockManagementView } from './components/StockManagementView';
import { BagTraceabilityView } from './components/BagTraceabilityView';
import { PmiReceiptView } from './components/PmiReceiptView';
import { PatientsView } from './components/PatientsView';
import { BloodComponentsView } from './components/BloodComponentsView';
import { WardsDoctorsView } from './components/WardsDoctorsView';
import { WardRequestsView } from './components/WardRequestsView';
import { CrossmatchView } from './components/CrossmatchView';
import { BloodIssueView } from './components/BloodIssueView';
import { CancellationsView } from './components/CancellationsView';
import { ColdStorageView } from './components/ColdStorageView';
import { StaffAdminView } from './components/StaffAdminView';
import { ReportsView } from './components/ReportsView';
import { ReagentRequestsView } from './components/ReagentRequestsView';

const PAGE_META: Record<ActiveTab, { title: string; subtitle: string }> = {
  ringkasan: {
    title: 'Ringkasan UTDRS',
    subtitle: 'Pantauan stok siap pakai, antrean permintaan ruangan, dan distribusi terbaru.',
  },
  stok: {
    title: 'Manajemen Stok Darah',
    subtitle:
      'Inventaris kantong darah (FEFO), penerimaan BAST dari PMI, dan telusur riwayat kantong dalam satu menu.',
  },
  input_data: {
    title: 'Input Data',
    subtitle:
      'Kelola master data pasien berdasarkan No. RM serta daftar nama ruangan dan dokter penanggung jawab.',
  },
  permintaan: {
    title: 'Permintaan Darah Ruangan',
    subtitle: 'Daftar order transfusi pasien dari IGD, ICU, OK, dan ruang rawat.',
  },
  crossmatch: {
    title: 'Uji Silang Serasi (Crossmatch)',
    subtitle: 'Input hasil kompatibilitas mayor, minor, autokontrol, dan reservasi kantong.',
  },
  pengeluaran: {
    title: 'Pengeluaran & Distribusi Darah',
    subtitle: 'Penyerahan kantong darah cocok ke ruangan dan pembaruan otomatis stok.',
  },
  pembatalan: {
    title: 'Pembatalan & Pengembalian Darah',
    subtitle: 'Catat pembatalan darah yang belum digunakan beserta tanggal, jam, pembatal, dan alasan.',
  },
  reagensia: {
    title: 'Permintaan Reagensia',
    subtitle: 'Pengajuan, pelacakan status, dan cetak formulir permintaan Sel Panel dan T-Cell ABO.',
  },
  laporan: {
    title: 'Laporan UTDRS',
    subtitle:
      'Laporan harian & periode per shift, pemakaian darah, batal, penerimaan/retur PMI, incompatible, rujukan PMI, dan reaksi transfusi.',
  },
  suhu: {
    title: 'Log Suhu Penyimpanan',
    subtitle: 'Catatan pemantauan cold chain refrigerator, freezer FFP, dan platelet agitator.',
  },
  admin: {
    title: 'Admin UTDRS',
    subtitle:
      'Khusus Super Admin: kelola akses petugas (User & PIN) serta master data komponen darah.',
  },
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [needsProviderSetup, setNeedsProviderSetup] = useState(false);
  const [canClaimFirstAdmin, setCanClaimFirstAdmin] = useState(false);
  const [claimingAdmin, setClaimingAdmin] = useState(false);
  const registeringRef = useRef(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('ringkasan');
  const [stockSubTab, setStockSubTab] = useState<'inventaris' | 'penerimaan' | 'telusur'>(
    'inventaris'
  );
  const [inputDataSubTab, setInputDataSubTab] = useState<'pasien' | 'referensi'>('pasien');
  const [adminSubTab, setAdminSubTab] = useState<'petugas' | 'komponen'>('petugas');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Domain records
  const [receipts, setReceipts] = useState<PmiReceipt[]>([]);
  const [bags, setBags] = useState<BloodBag[]>([]);
  const [requests, setRequests] = useState<BloodRequest[]>([]);
  const [crossmatches, setCrossmatches] = useState<CrossmatchRecord[]>([]);
  const [issues, setIssues] = useState<BloodIssue[]>([]);
  const [cancellations, setCancellations] = useState<BloodCancellation[]>([]);
  const [tempLogs, setTempLogs] = useState<ColdStorageLog[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [rawComponentConfigs, setRawComponentConfigs] = useState<BloodComponentConfig[]>([]);
  const [wards, setWards] = useState<WardRecord[]>([]);
  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);
  const [referrals, setReferrals] = useState<PmiReferral[]>([]);
  const [reactions, setReactions] = useState<TransfusionReaction[]>([]);
  const [reagentRequests, setReagentRequests] = useState<ReagentRequest[]>([]);

  // Cross-module workflow preselection
  const [preselectReqId, setPreselectReqId] = useState<string | null>(null);
  const [preselectXmId, setPreselectXmId] = useState<string | null>(null);
  const [preselectBagNo, setPreselectBagNo] = useState<string | null>(null);
  const [preselectNoRm, setPreselectNoRm] = useState<string | null>(null);
  const [requestedReportsSubTab, setRequestedReportsSubTab] = useState<
    'harian' | 'dropping' | 'reaksi' | 'rujukan' | null
  >(null);

  useEffect(() => {
    void testConnection();
  }, []);

  const ensureStaffProfile = useCallback(async (currentUser: User): Promise<StaffProfile> => {
    const ref = doc(db, 'staff', currentUser.uid);
    let snap;
    try {
      snap = await getDoc(ref);
    } catch (firstErr) {
      const code = extractAuthErrorCode(firstErr);
      if (code === 'permission-denied') {
        try {
          await currentUser.getIdToken(true);
          snap = await getDoc(ref);
        } catch (retryErr) {
          handleFirestoreError(retryErr, OperationType.GET, `staff/${currentUser.uid}`);
        }
      } else {
        handleFirestoreError(firstErr, OperationType.GET, `staff/${currentUser.uid}`);
      }
    }

    if (snap && snap.exists()) {
      return snap.data() as StaffProfile;
    }

    const emailStr = (currentUser.email || '').slice(0, 160);
    const derivedUsername = normalizeUsername(emailStr.split('@')[0] || 'petugas').slice(0, 40);
    const isDefaultAdmin =
      currentUser.emailVerified && currentUser.email?.toLowerCase() === ADMIN_EMAIL;

    const baseProfile: Omit<StaffProfile, 'role'> = {
      uid: currentUser.uid,
      displayName: (currentUser.displayName || derivedUsername || 'Petugas').slice(0, 100),
      username: derivedUsername,
      email: emailStr,
      unit: 'UTDRS',
    };

    if (isDefaultAdmin) {
      const adminProfile: StaffProfile = { ...baseProfile, role: 'super_admin' };
      try {
        await setDoc(ref, {
          ...adminProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `staff/${currentUser.uid}`);
      }
      return adminProfile;
    }

    const setupRef = doc(db, 'app_config', 'auth_setup');
    let setupExists = true;
    try {
      const setupSnap = await getDoc(setupRef);
      setupExists = setupSnap.exists();
    } catch {
      setupExists = true;
    }

    if (!setupExists) {
      const firstAdminProfile: StaffProfile = { ...baseProfile, role: 'super_admin' };
      try {
        const batch = writeBatch(db);
        batch.set(setupRef, {
          claimed: true,
          adminUid: currentUser.uid,
          createdAt: serverTimestamp(),
        });
        batch.set(ref, {
          ...firstAdminProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        return firstAdminProfile;
      } catch {
        // Jika akun lain baru saja mengklaim admin secara bersamaan, lanjutkan sebagai viewer.
      }
    }

    const viewerProfile: StaffProfile = { ...baseProfile, role: 'viewer' };
    try {
      await setDoc(ref, {
        ...viewerProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `staff/${currentUser.uid}`);
    }

    return viewerProfile;
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);
      if (!nextUser) {
        setProfile(null);
        setCanClaimFirstAdmin(false);
        setReceipts([]);
        setBags([]);
        setRequests([]);
        setCrossmatches([]);
        setIssues([]);
        setCancellations([]);
        setTempLogs([]);
        setPatients([]);
        setRawComponentConfigs([]);
        setWards([]);
        setDoctors([]);
        setReferrals([]);
        setReactions([]);
        setReagentRequests([]);
        setAuthReady(true);
        return;
      }

      if (registeringRef.current) {
        setAuthReady(true);
        return;
      }

      try {
        const staff = await ensureStaffProfile(nextUser);
        setProfile(staff);
        if (staff.role === 'viewer') {
          try {
            const setupSnap = await getDoc(doc(db, 'app_config', 'auth_setup'));
            setCanClaimFirstAdmin(!setupSnap.exists());
          } catch {
            setCanClaimFirstAdmin(false);
          }
        } else {
          setCanClaimFirstAdmin(false);
        }
      } catch (err) {
        setAuthError(extractFriendlyError(err));
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [ensureStaffProfile]);

  const isAdmin =
    (Boolean(user?.emailVerified) && user?.email?.toLowerCase() === ADMIN_EMAIL) ||
    isSuperAdminRole(profile?.role);
  const isStaff =
    isAdmin ||
    profile?.role === 'analis' ||
    profile?.role === 'petugas';

  useEffect(() => {
    if (!isAdmin && activeTab === 'admin') {
      setActiveTab('ringkasan');
    }
  }, [isAdmin, activeTab]);

  const loadAllData = useCallback(async () => {
    if (!user || !isStaff) return;
    setDataLoading(true);
    setDataError(null);
    const fetchCollection = async (colName: string, maxDocs: number) => {
      try {
        return await getDocs(query(collection(db, colName), limit(maxDocs)));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, colName);
      }
    };
    try {
      const [
        recSnap,
        bagSnap,
        reqSnap,
        xmSnap,
        issSnap,
        btlSnap,
        logSnap,
        ptSnap,
        compSnap,
        wardSnap,
        docSnap,
        refSnap,
        rxSnap,
        rgSnap,
      ] = await Promise.all([
        fetchCollection('pmi_receipts', 200),
        fetchCollection('blood_bags', 300),
        fetchCollection('blood_requests', 200),
        fetchCollection('crossmatches', 200),
        fetchCollection('blood_issues', 200),
        fetchCollection('blood_cancellations', 200),
        fetchCollection('cold_storage_logs', 150),
        fetchCollection('patients', 300),
        fetchCollection('blood_components', 100),
        fetchCollection('wards', 200),
        fetchCollection('doctors', 200),
        fetchCollection('pmi_referrals', 200),
        fetchCollection('transfusion_reactions', 200),
        fetchCollection('reagent_requests', 200),
      ]);

      setReceipts(
        recSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PmiReceipt, 'id'>) }))
          .sort((a, b) => b.tanggalTerima.localeCompare(a.tanggalTerima))
      );
      setBags(
        bagSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<BloodBag, 'id'>) }))
          .sort((a, b) => a.tanggalExpired.localeCompare(b.tanggalExpired))
      );
      setRequests(
        reqSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<BloodRequest, 'id'>) }))
          .sort((a, b) => b.tanggalPermintaan.localeCompare(a.tanggalPermintaan))
      );
      setCrossmatches(
        xmSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CrossmatchRecord, 'id'>) }))
          .sort((a, b) => b.tanggalUji.localeCompare(a.tanggalUji))
      );
      setIssues(
        issSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<BloodIssue, 'id'>) }))
          .sort((a, b) => b.tanggalKeluar.localeCompare(a.tanggalKeluar))
      );
      setCancellations(
        btlSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<BloodCancellation, 'id'>) }))
          .sort((a, b) =>
            `${b.tanggalBatal} ${b.jamBatal}`.localeCompare(`${a.tanggalBatal} ${a.jamBatal}`)
          )
      );
      setTempLogs(
        logSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ColdStorageLog, 'id'>) }))
          .sort((a, b) => b.waktuCatat.localeCompare(a.waktuCatat))
      );
      setPatients(
        ptSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PatientRecord, 'id'>) }))
          .sort((a, b) => a.namaPasien.localeCompare(b.namaPasien))
      );
      setRawComponentConfigs(compSnap.docs.map((d) => d.data() as BloodComponentConfig));
      setWards(
        wardSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<WardRecord, 'id'>) }))
          .sort((a, b) => a.nama.localeCompare(b.nama))
      );
      setDoctors(
        docSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<DoctorRecord, 'id'>) }))
          .sort((a, b) => a.nama.localeCompare(b.nama))
      );
      setReferrals(
        refSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PmiReferral, 'id'>) }))
          .sort((a, b) =>
            `${b.tanggalRujukan} ${b.jamRujukan || ''}`.localeCompare(
              `${a.tanggalRujukan} ${a.jamRujukan || ''}`
            )
          )
      );
      setReactions(
        rxSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<TransfusionReaction, 'id'>) }))
          .sort((a, b) =>
            `${b.tanggalKejadian} ${b.jamKejadian || ''}`.localeCompare(
              `${a.tanggalKejadian} ${a.jamKejadian || ''}`
            )
          )
      );
      setReagentRequests(
        rgSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ReagentRequest, 'id'>) }))
          .sort((a, b) =>
            `${b.tanggalPermintaan} ${b.jamPermintaan || ''}`.localeCompare(
              `${a.tanggalPermintaan} ${a.jamPermintaan || ''}`
            )
          )
      );
    } catch (err) {
      setDataError(extractFriendlyError(err));
    } finally {
      setDataLoading(false);
    }
  }, [user, isStaff]);

  useEffect(() => {
    if (authReady && user && isStaff) {
      void loadAllData();
    }
  }, [authReady, user, isStaff, loadAllData]);

  const handleSignIn = async (username: string, pin: string) => {
    setAuthLoading(true);
    setAuthError(null);
    setNeedsProviderSetup(false);
    try {
      const email = usernameToAuthEmail(username);
      await signInWithEmailAndPassword(auth, email, pin);
    } catch (err) {
      const code = extractAuthErrorCode(err);
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        setNeedsProviderSetup(true);
      }
      setAuthError(extractFriendlyAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (params: {
    displayName: string;
    username: string;
    unit: string;
    pin: string;
  }) => {
    setAuthLoading(true);
    setAuthError(null);
    setNeedsProviderSetup(false);
    registeringRef.current = true;
    try {
      const normUser = normalizeUsername(params.username).slice(0, 40);
      const email = usernameToAuthEmail(normUser);
      const cred = await createUserWithEmailAndPassword(auth, email, params.pin);

      const staffRef = doc(db, 'staff', cred.user.uid);
      const setupRef = doc(db, 'app_config', 'auth_setup');
      const setupSnap = await getDoc(setupRef);
      const baseProfile: Omit<StaffProfile, 'role'> = {
        uid: cred.user.uid,
        displayName: params.displayName.trim().slice(0, 100),
        username: normUser,
        email: (cred.user.email || email).slice(0, 160),
        unit: (params.unit.trim() || 'UTDRS').slice(0, 80),
      };

      if (!setupSnap.exists()) {
        const adminProfile: StaffProfile = { ...baseProfile, role: 'super_admin' };
        try {
          const batch = writeBatch(db);
          batch.set(setupRef, {
            claimed: true,
            adminUid: cred.user.uid,
            createdAt: serverTimestamp(),
          });
          batch.set(staffRef, {
            ...adminProfile,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
          setUser(cred.user);
          setProfile(adminProfile);
          return;
        } catch {
          // Jika klaim admin sudah dipakai bersamaan oleh pengguna lain, simpan sebagai viewer.
        }
      }

      const viewerProfile: StaffProfile = { ...baseProfile, role: 'viewer' };
      try {
        await setDoc(staffRef, {
          ...viewerProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `staff/${cred.user.uid}`);
      }
      setUser(cred.user);
      setProfile(viewerProfile);
      setCanClaimFirstAdmin(false);
    } catch (err) {
      const code = extractAuthErrorCode(err);
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        setNeedsProviderSetup(true);
      }
      setAuthError(extractFriendlyAuthError(err));
    } finally {
      registeringRef.current = false;
      setAuthLoading(false);
    }
  };

  const handleClaimFirstAdmin = async () => {
    if (!user || !profile) return;
    setClaimingAdmin(true);
    setAuthError(null);
    try {
      const setupRef = doc(db, 'app_config', 'auth_setup');
      const setupSnap = await getDoc(setupRef);
      if (setupSnap.exists()) {
        setCanClaimFirstAdmin(false);
        setAuthError('Akun Admin utama sudah pernah diklaim oleh pengguna lain.');
        return;
      }
      const staffRef = doc(db, 'staff', user.uid);
      const batch = writeBatch(db);
      batch.set(setupRef, {
        claimed: true,
        adminUid: user.uid,
        createdAt: serverTimestamp(),
      });
      batch.update(staffRef, {
        role: 'super_admin',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setProfile({ ...profile, role: 'super_admin' });
      setCanClaimFirstAdmin(false);
    } catch (err) {
      setCanClaimFirstAdmin(false);
      setAuthError(
        `Gagal mengklaim akun admin pertama. Kemungkinan admin sudah diklaim sebelumnya. (${extractFriendlyError(err)})`
      );
    } finally {
      setClaimingAdmin(false);
    }
  };

  const handleRetryProfile = useCallback(async () => {
    if (!user) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      await user.getIdToken(true);
      const staff = await ensureStaffProfile(user);
      setProfile(staff);
      if (staff.role === 'viewer') {
        try {
          const setupSnap = await getDoc(doc(db, 'app_config', 'auth_setup'));
          setCanClaimFirstAdmin(!setupSnap.exists());
        } catch {
          setCanClaimFirstAdmin(false);
        }
      } else {
        setCanClaimFirstAdmin(false);
      }
    } catch (err) {
      setAuthError(extractFriendlyError(err));
    } finally {
      setAuthLoading(false);
    }
  }, [user, ensureStaffProfile]);

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleSeedDemo = async () => {
    if (!user || !isStaff) return;
    setSeeding(true);
    setDataError(null);
    try {
      await seedDemoData(user.uid, profile?.displayName || 'Petugas UTDRS');
      await loadAllData();
    } catch (err) {
      setDataError(extractFriendlyError(err));
    } finally {
      setSeeding(false);
    }
  };

  const pendingRequestsCount = useMemo(
    () =>
      requests.filter((r) => r.status === 'menunggu' || r.status === 'proses_crossmatch').length,
    [requests]
  );

  const lowStockAlertCount = useMemo(
    () =>
      bags.filter(
        (b) =>
          b.status === 'tersedia' &&
          b.hasilImltd === 'non_reaktif' &&
          daysUntil(b.tanggalExpired) <= 7
      ).length,
    [bags]
  );

  const componentConfigs = useMemo(
    () => mergeComponentConfigs(rawComponentConfigs),
    [rawComponentConfigs]
  );

  const hasAnyData =
    receipts.length > 0 || bags.length > 0 || requests.length > 0 || tempLogs.length > 0;

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <p className="text-sm text-slate-600">Memuat workspace Bank Darah...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        onSignIn={handleSignIn}
        onRegister={handleRegister}
        loading={authLoading}
        error={authError}
        needsProviderSetup={needsProviderSetup}
      />
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
          <p className="text-sm text-slate-700">
            {authError || 'Menyiapkan profil petugas UTDRS...'}
          </p>
          {authError && (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void handleRetryProfile()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${authLoading ? 'animate-spin' : ''}`} />
                {authLoading ? 'Mencoba...' : 'Coba Lagi'}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Kembali ke Halaman Masuk
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!isStaff) {
    const accountLabel = profile.username || user.email?.split('@')[0] || 'Pengguna';
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-4">
            {canClaimFirstAdmin ? (
              <ShieldCheck className="w-6 h-6" />
            ) : (
              <ShieldAlert className="w-6 h-6" />
            )}
          </div>
          <h2 className="text-lg font-semibold text-slate-900 mb-2">
            {canClaimFirstAdmin
              ? 'Klaim Akun Super Admin Pertama'
              : 'Menunggu Persetujuan Super Admin'}
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed mb-5">
            {canClaimFirstAdmin ? (
              <>
                Belum ada akun <strong>Super Admin UTDRS</strong> yang diklaim. Klik tombol di
                bawah untuk menetapkan akun <strong>{accountLabel}</strong> sebagai Super Admin
                utama (dikunci otomatis sekali pakai).
              </>
            ) : (
              <>
                Akun <strong>{accountLabel}</strong> telah berhasil masuk dengan status{' '}
                <strong>viewer</strong>. Minta Super Admin UTDRS mengaktifkan peran Anda di menu{' '}
                <strong>Akses Petugas</strong>.
              </>
            )}
          </p>

          {authError && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 text-left">
              {authError}
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            {canClaimFirstAdmin && (
              <button
                type="button"
                onClick={handleClaimFirstAdmin}
                disabled={claimingAdmin}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {claimingAdmin ? 'Mengaktifkan Admin...' : 'Klaim Akun Admin Utama'}
              </button>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Keluar Akun
            </button>
          </div>
        </div>
      </div>
    );
  }

  const meta = PAGE_META[activeTab];

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isAdmin={isAdmin}
        profile={profile}
        pendingRequestsCount={pendingRequestsCount}
        lowStockAlertCount={lowStockAlertCount}
        onSignOut={handleSignOut}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base lg:text-lg font-semibold text-slate-900 truncate whitespace-nowrap">
              {meta.title}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => void loadAllData()}
            disabled={dataLoading}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
            {dataLoading ? 'Memuat...' : 'Segarkan'}
          </button>
        </header>

        {/* Main workspace viewport */}
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">
          <p className="text-sm text-slate-500 mb-6">{meta.subtitle}</p>

          {dataError && (
            <div className="mb-6 p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
              {dataError}
            </div>
          )}

          {activeTab === 'ringkasan' && (
            <OverviewView
              bags={bags}
              receipts={receipts}
              requests={requests}
              crossmatches={crossmatches}
              issues={issues}
              tempLogs={tempLogs}
              onNavigate={setActiveTab}
              onOpenDroppingReport={() => {
                setRequestedReportsSubTab('dropping');
                setActiveTab('laporan');
              }}
              onSeedDemo={handleSeedDemo}
              seeding={seeding}
              hasAnyData={hasAnyData}
            />
          )}

          {activeTab === 'stok' && (
            <div className="space-y-6">
              <div
                className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto"
                role="tablist"
                aria-label="Submenu Manajemen Stok"
              >
                {(
                  [
                    {
                      id: 'inventaris',
                      label: 'Stok Kantong',
                      icon: Droplets,
                    },
                    {
                      id: 'penerimaan',
                      label: 'Penerimaan PMI',
                      icon: PackagePlus,
                    },
                    {
                      id: 'telusur',
                      label: 'Telusur Kantong',
                      icon: SearchCode,
                    },
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = stockSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStockSubTab(sub.id)}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-red-700 text-red-800 font-semibold'
                          : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              {stockSubTab === 'inventaris' && (
                <StockManagementView
                  bags={bags}
                  componentConfigs={componentConfigs}
                  crossmatches={crossmatches}
                  issues={issues}
                  canEdit={isStaff}
                  isAdmin={isAdmin}
                  onTraceBag={(nomorKantong) => {
                    setPreselectBagNo(nomorKantong);
                    setStockSubTab('telusur');
                  }}
                  onRefresh={loadAllData}
                />
              )}

              {stockSubTab === 'penerimaan' && (
                <PmiReceiptView
                  receipts={receipts}
                  bags={bags}
                  componentConfigs={componentConfigs}
                  uid={user.uid}
                  staffName={profile?.displayName || 'Petugas UTDRS'}
                  canEdit={isStaff}
                  onTraceBag={(nomorKantong) => {
                    setPreselectBagNo(nomorKantong);
                    setStockSubTab('telusur');
                  }}
                  onRefresh={loadAllData}
                />
              )}

              {stockSubTab === 'telusur' && (
                <BagTraceabilityView
                  bags={bags}
                  receipts={receipts}
                  requests={requests}
                  crossmatches={crossmatches}
                  issues={issues}
                  preselectedBagNumber={preselectBagNo}
                  onClearPreselect={() => setPreselectBagNo(null)}
                  onOpenPatient={(noRm) => {
                    setPreselectNoRm(noRm);
                    setInputDataSubTab('pasien');
                    setActiveTab('input_data');
                  }}
                />
              )}
            </div>
          )}

          {activeTab === 'input_data' && (
            <div className="space-y-6">
              <div
                className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto"
                role="tablist"
                aria-label="Submenu Input Data"
              >
                {(
                  [
                    {
                      id: 'pasien',
                      label: 'Data Pasien',
                      icon: FileHeart,
                    },
                    {
                      id: 'referensi',
                      label: 'Ruangan & Dokter',
                      icon: Building2,
                    },
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = inputDataSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setInputDataSubTab(sub.id)}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-red-700 text-red-800 font-semibold'
                          : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              {inputDataSubTab === 'pasien' && (
                <PatientsView
                  patients={patients}
                  requests={requests}
                  crossmatches={crossmatches}
                  issues={issues}
                  uid={user.uid}
                  staffName={profile?.displayName || 'Petugas UTDRS'}
                  canEdit={isStaff}
                  preselectedNoRm={preselectNoRm}
                  onClearPreselect={() => setPreselectNoRm(null)}
                  onTraceBag={(nomorKantong) => {
                    setPreselectBagNo(nomorKantong);
                    setStockSubTab('telusur');
                    setActiveTab('stok');
                  }}
                  onRefresh={loadAllData}
                />
              )}

              {inputDataSubTab === 'referensi' && (
                <WardsDoctorsView
                  wards={wards}
                  doctors={doctors}
                  uid={user.uid}
                  canEdit={isStaff}
                  onRefresh={loadAllData}
                />
              )}
            </div>
          )}

          {activeTab === 'admin' && isAdmin && (
            <div className="space-y-6">
              <div
                className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto"
                role="tablist"
                aria-label="Submenu Admin"
              >
                {(
                  [
                    {
                      id: 'petugas',
                      label: 'Akses Petugas',
                      icon: Users,
                    },
                    {
                      id: 'komponen',
                      label: 'Master Komponen',
                      icon: SlidersHorizontal,
                    },
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = adminSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setAdminSubTab(sub.id)}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-red-700 text-red-800 font-semibold'
                          : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              {adminSubTab === 'petugas' && <StaffAdminView currentUid={user.uid} />}

              {adminSubTab === 'komponen' && (
                <BloodComponentsView
                  configs={componentConfigs}
                  uid={user.uid}
                  canEdit={isAdmin}
                  onRefresh={loadAllData}
                />
              )}
            </div>
          )}

          {activeTab === 'permintaan' && (
            <WardRequestsView
              requests={requests}
              patients={patients}
              wards={wards}
              doctors={doctors}
              crossmatches={crossmatches}
              issues={issues}
              cancellations={cancellations}
              bags={bags}
              uid={user.uid}
              staffName={profile?.displayName || 'Petugas UTDRS'}
              canEdit={isStaff}
              onStartCrossmatch={(reqId) => {
                setPreselectReqId(reqId);
                setActiveTab('crossmatch');
              }}
              onProceedToIssue={(xmId) => {
                setPreselectXmId(xmId);
                setActiveTab('pengeluaran');
              }}
              onRefresh={loadAllData}
            />
          )}

          {activeTab === 'crossmatch' && (
            <CrossmatchView
              crossmatches={crossmatches}
              requests={requests}
              bags={bags}
              issues={issues}
              cancellations={cancellations}
              componentConfigs={componentConfigs}
              uid={user.uid}
              staffName={profile?.displayName || 'Analis UTDRS'}
              canEdit={isStaff}
              preselectedRequestId={preselectReqId}
              onClearPreselect={() => setPreselectReqId(null)}
              onProceedToIssue={(xmId) => {
                setPreselectXmId(xmId);
                setActiveTab('pengeluaran');
              }}
              onRefresh={loadAllData}
            />
          )}

          {activeTab === 'pengeluaran' && (
            <BloodIssueView
              issues={issues}
              crossmatches={crossmatches}
              bags={bags}
              requests={requests}
              cancellations={cancellations}
              uid={user.uid}
              staffName={profile?.displayName || 'Petugas UTDRS'}
              canEdit={isStaff}
              preselectedCrossmatchId={preselectXmId}
              onClearPreselect={() => setPreselectXmId(null)}
              onRefresh={loadAllData}
            />
          )}

          {activeTab === 'pembatalan' && (
            <CancellationsView
              cancellations={cancellations}
              bags={bags}
              requests={requests}
              crossmatches={crossmatches}
              issues={issues}
              uid={user.uid}
              staffName={profile?.displayName || 'Petugas UTDRS'}
              canEdit={isStaff}
              onRefresh={loadAllData}
            />
          )}

          {activeTab === 'reagensia' && (
            <ReagentRequestsView
              items={reagentRequests}
              uid={user.uid}
              staffName={profile?.displayName || 'Petugas UTDRS'}
              canEdit={isStaff}
              onRefresh={loadAllData}
            />
          )}

          {activeTab === 'laporan' && (
            <ReportsView
              receipts={receipts}
              bags={bags}
              requests={requests}
              crossmatches={crossmatches}
              issues={issues}
              cancellations={cancellations}
              referrals={referrals}
              reactions={reactions}
              wardNames={wards.map((w) => w.nama)}
              uid={user.uid}
              staffName={profile?.displayName || 'Petugas UTDRS'}
              canEdit={isStaff}
              isAdmin={isAdmin}
              requestedSubTab={requestedReportsSubTab}
              onClearRequestedSubTab={() => setRequestedReportsSubTab(null)}
              onRefresh={loadAllData}
            />
          )}

          {activeTab === 'suhu' && (
            <ColdStorageView
              logs={tempLogs}
              uid={user.uid}
              staffName={profile?.displayName || 'Petugas UTDRS'}
              canEdit={isStaff}
              onRefresh={loadAllData}
            />
          )}
        </main>
      </div>
    </div>
  );
}
