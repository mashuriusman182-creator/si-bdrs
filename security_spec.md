# Security Spec — Database Bank Darah (UTDRS RS Tiara Bekasi)

## 1. Data Invariants
1. **Authenticated & Verified Only**: Tidak ada data klinis yang boleh dibaca atau ditulis tanpa autentikasi Google dengan `email_verified == true`.
2. **RBAC Admin & Staff**:
   - `isAdmin()`: Email terverifikasi `bankdarah.rstarakan@gmail.com` atau dokumen `/staff/{uid}` memiliki `role == 'admin'`.
   - `isStaff()`: `isAdmin()` atau dokumen `/staff/{uid}` memiliki `role` dalam `['admin', 'analis', 'petugas']`.
   - `isOwner(uid)`: `request.auth.uid == uid`.
3. **PII Isolation**: Koleksi `/staff/{uid}` menyimpan `email` dan hanya boleh dibaca oleh pemilik akun atau admin. Pengguna baru tidak boleh menetapkan `role` tinggi sendiri (`role` wajib `'viewer'` saat registrasi mandiri).
4. **Relational Integrity**:
   - Setiap `blood_bags` merujuk ke `receiptId` yang ada pada `/pmi_receipts/{receiptId}` (cek `existsAfter` agar mendukung `writeBatch` atomik saat penerimaan PMI).
   - Setiap `crossmatches` merujuk ke `requestId` (`/blood_requests`) dan `bagId` (`/blood_bags`) yang valid.
   - Setiap `blood_issues` merujuk ke `requestId`, `crossmatchId`, dan `bagId` yang valid.
5. **Immutable & Server Timestamps**: `createdBy`, `createdAt` tidak dapat diubah saat `update`. `createdAt == request.time` saat `create`, dan `updatedAt == request.time` saat `update`.
6. **Terminal State Locking**:
   - `blood_bags` dengan status terminal (`keluar`, `musnah`, `retur_pmi`) tidak boleh diubah lagi kecuali oleh `isAdmin()`.
   - `blood_requests` dengan status terminal (`terdistribusi`, `batal`) tidak boleh diubah lagi kecuali oleh `isAdmin()`.
7. **Strict Validation**: Semua ID dokumen mengikuti `^[a-zA-Z0-9_\-]+$` dengan panjang `<= 128`, semua string memiliki batas `.size()`, dan semua `create` menggunakan `hasAll` + `hasOnly`, serta `update` menggunakan `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read** ke `/blood_bags` → ditolak (`request.auth == null`).
2. **Unverified email spoofing** (`email: 'bankdarah.rstarakan@gmail.com'`, `email_verified: false`) → ditolak (`email_verified == true`).
3. **Self-assigned admin** pada `/staff/{uid}` saat `create` dengan `{ role: 'admin' }` oleh pengguna non-admin → ditolak.
4. **PII Scraping**: Petugas non-admin melakukan `get` pada `/staff/{otherUid}` → ditolak.
5. **Shadow Field Injection** pada `/blood_bags/{bagId}` dengan field tambahan `isOverride: true` → ditolak (`hasOnly`).
6. **Identity Spoofing**: Membuat `blood_requests` dengan `createdBy: 'other_uid'` → ditolak (`createdBy == request.auth.uid`).
7. **Client Timestamp Forgery**: Membuat `pmi_receipts` dengan `createdAt` bukan `request.time` → ditolak.
8. **ID Poisoning**: Membuat `blood_bags` dengan ID dokumen berisi spasi atau panjang `> 128` karakter → ditolak (`isValidId`).
9. **Value Poisoning**: Update `blood_bags` dengan `nomorKantong` bertipe number atau string `> 64` karakter → ditolak (`isValidBloodBag`).
10. **Terminal State Bypass**: Mengubah status `blood_bags` dari `'keluar'` kembali ke `'tersedia'` oleh non-admin → ditolak.
11. **Orphan Crossmatch**: Membuat `crossmatches` merujuk ke `requestId` atau `bagId` yang tidak ada di Firestore → ditolak (`exists`).
12. **Immutable Field Overwrite**: Update `blood_requests` mencoba mengubah `createdBy` atau `createdAt` → ditolak (`affectedKeys().hasOnly(...)`).
