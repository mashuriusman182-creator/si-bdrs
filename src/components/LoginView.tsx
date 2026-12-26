import { useState } from 'react';
import {
  ArrowLeft,
  Droplets,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import { FIREBASE_AUTH_PROVIDERS_URL, normalizeUsername } from '../lib/firebase';

interface LoginViewProps {
  onSignIn: (username: string, pin: string) => Promise<void>;
  onRegister: (params: {
    displayName: string;
    username: string;
    unit: string;
    pin: string;
  }) => Promise<void>;
  loading: boolean;
  error: string | null;
  needsProviderSetup?: boolean;
  notice?: string | null;
}

export function LoginView({
  onSignIn,
  onRegister,
  loading,
  error,
  needsProviderSetup = false,
  notice = null,
}: LoginViewProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [mode, setMode] = useState<'login' | 'claim_admin'>('login');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [unit, setUnit] = useState('UTDRS');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const activeError = localError || error;

  const handleSubmitLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const normUser = normalizeUsername(username);
    if (normUser.length < 3) {
      setLocalError('Username minimal 3 karakter (huruf, angka, titik, atau garis bawah).');
      return;
    }
    if (!/^\d{6,12}$/.test(pin.trim())) {
      setLocalError('PIN harus berupa 6 sampai 12 angka.');
      return;
    }
    await onSignIn(normUser, pin.trim());
  };

  const handleSubmitClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const cleanName = displayName.trim();
    const normUser = normalizeUsername(username);
    if (cleanName.length < 2) {
      setLocalError('Nama lengkap Super Admin wajib diisi.');
      return;
    }
    if (normUser.length < 3) {
      setLocalError('Username minimal 3 karakter (huruf, angka, titik, atau garis bawah).');
      return;
    }
    if (!/^\d{6,12}$/.test(pin.trim())) {
      setLocalError('PIN harus berupa 6 sampai 12 angka.');
      return;
    }
    if (pin.trim() !== confirmPin.trim()) {
      setLocalError('Konfirmasi PIN tidak sama dengan PIN yang dimasukkan.');
      return;
    }
    await onRegister({
      displayName: cleanName,
      username: normUser,
      unit: unit.trim() || 'UTDRS',
      pin: pin.trim(),
    });
  };

  const switchMode = (next: 'login' | 'claim_admin') => {
    setMode(next);
    setLocalError(null);
    setPin('');
    setConfirmPin('');
    if (next === 'claim_admin' && !username.trim()) {
      setUsername('admin.utdrs');
    }
    if (next === 'claim_admin' && !displayName.trim()) {
      setDisplayName('Super Admin UTDRS');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left panel: Architectural Blood Bank photography */}
      <div className="relative lg:w-1/2 min-h-[240px] lg:min-h-screen bg-slate-900 overflow-hidden flex items-end">
        {!imgFailed ? (
          <img
            src="/src/assets/images/blood_bank_lab_1798012403236.jpg"
            alt="Ruang laboratorium dan lemari penyimpanan darah UTDRS"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-red-950 flex items-center justify-center">
            <Droplets className="w-20 h-20 text-white/20" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent" />
        <div className="relative z-10 p-8 lg:p-14 text-white max-w-xl">
          <p className="text-xs font-medium text-slate-300 mb-3 tracking-wide">
            Unit Transfusi Darah Rumah Sakit
          </p>
          <h1
            className="text-3xl lg:text-4xl font-semibold tracking-tight leading-tight mb-4"
            style={{ textWrap: 'balance' }}
          >
            Pengelolaan darah yang akurat dari penerimaan PMI hingga transfusi.
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Database terintegrasi untuk mencatat BAST penerimaan PMI, permintaan ruangan, uji
            silang serasi (crossmatch), pengeluaran kantong darah, pembatalan, dan pemantauan suhu
            penyimpanan.
          </p>
        </div>
      </div>

      {/* Right panel: User & PIN Login Card */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-14 bg-white">
        <div className="w-full max-w-sm">
          <div className="flex items-center gap-3 mb-7 bg-yellow-300 border border-yellow-400 rounded-xl px-4 py-3">
            <div className="w-10 h-10 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
              <Droplets className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-red-600 leading-tight">
                Bank Darah RS Tiara Bekasi
              </h2>
              <p className="text-xs font-medium text-red-700">Sistem Informasi Database UTDRS</p>
            </div>
          </div>

          {mode === 'claim_admin' && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Kembali ke Halaman Masuk
            </button>
          )}

          <div className="mb-5">
            <h3 className="text-xl font-semibold text-slate-900 mb-1.5">
              {mode === 'login' ? 'Masuk dengan User & PIN' : 'Klaim Akun Super Admin Pertama'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {mode === 'login'
                ? 'Masukkan username dan PIN yang diberikan oleh Super Admin UTDRS.'
                : 'Jika belum ada Super Admin, akun pertama ini otomatis menjadi Super Admin dan mengunci klaim sekali pakai.'}
            </p>
          </div>

          {notice && (
            <div className="mb-4 p-3 rounded-lg border border-blue-200 bg-blue-50 text-xs text-blue-900 leading-relaxed">
              {notice}
            </div>
          )}

          {activeError && (
            <div className="mb-4 p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 leading-relaxed space-y-2">
              <p>{activeError}</p>
              {needsProviderSetup && (
                <div className="pt-2 border-t border-red-200 text-red-900 space-y-1.5">
                  <p className="font-semibold">Langkah mengaktifkan login User &amp; PIN:</p>
                  <ol className="list-decimal list-inside space-y-0.5 text-[11px]">
                    <li>Buka halaman Sign-in method di Firebase Console di bawah.</li>
                    <li>
                      Klik <strong>Email/Password</strong>, lalu aktifkan <strong>Enable</strong>{' '}
                      dan klik <strong>Save</strong>.
                    </li>
                    <li>Kembali ke halaman ini lalu masuk atau klaim akun Super Admin.</li>
                  </ol>
                  <a
                    href={FIREBASE_AUTH_PROVIDERS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold underline text-red-800 pt-1"
                  >
                    Buka Pengaturan Firebase Auth
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
          )}

          {mode === 'login' ? (
            <>
              <form onSubmit={handleSubmitLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    maxLength={32}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Contoh: admin.utdrs"
                    className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PIN (6–12 angka)
                  </label>
                  <div className="relative">
                    <input
                      type={showPin ? 'text' : 'password'}
                      required
                      inputMode="numeric"
                      autoComplete="current-password"
                      maxLength={12}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••••"
                      className="w-full pl-3 pr-10 py-2.5 text-sm font-mono tracking-widest border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                    >
                      {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  {loading ? 'Memverifikasi...' : 'Masuk ke Workspace'}
                </button>
              </form>

              <div className="mt-5 p-3.5 rounded-xl border border-amber-200 bg-amber-50 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-amber-900">
                    Klaim Akun Super Admin Pertama
                  </p>
                  <p className="text-[11px] text-amber-800 leading-relaxed mt-0.5">
                    Belum ada Super Admin? Klaim akun utama sekali pakai.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('claim_admin')}
                  className="shrink-0 px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 bg-amber-200 hover:bg-amber-300 rounded-md whitespace-nowrap cursor-pointer"
                >
                  Klaim Admin
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={handleSubmitClaimAdmin} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap Super Admin *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Contoh: Super Admin UTDRS"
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
                    autoComplete="username"
                    maxLength={32}
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase())}
                    placeholder="admin.utdrs"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="UTDRS"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PIN (6–12 angka) *
                  </label>
                  <input
                    type={showPin ? 'text' : 'password'}
                    required
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={12}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••••"
                    className="w-full px-3 py-2 text-sm font-mono tracking-widest border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                  />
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
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••••"
                    className="w-full px-3 py-2 text-sm font-mono tracking-widest border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPin}
                  onChange={(e) => setShowPin(e.target.checked)}
                  className="accent-red-700"
                />
                Tampilkan PIN
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {loading ? 'Memproses...' : 'Klaim & Masuk sebagai Super Admin'}
              </button>
            </form>
          )}

          <div className="mt-7 pt-5 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-500 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Pembuatan akun petugas baru dilakukan langsung oleh Super Admin melalui menu{' '}
              <strong>Akses Petugas</strong>.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
