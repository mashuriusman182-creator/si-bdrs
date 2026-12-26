import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  ImageIcon,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  ATTACHMENT_CATEGORY_LABELS,
  type AttachmentCategory,
  type AttachmentOwnerType,
  type LabAttachment,
} from '../types/bloodBank';
import {
  deleteLabAttachment,
  fetchAttachmentsByOwner,
  fetchAttachmentsByRm,
  formatBytes,
  isSafeImageDataUrl,
  uploadLabAttachment,
} from '../lib/attachments';
import { extractFriendlyError } from '../lib/utils';

interface LabAttachmentPanelProps {
  ownerType: AttachmentOwnerType;
  ownerId: string;
  noRm: string;
  namaPasien: string;
  categories: AttachmentCategory[];
  /** Jika true, tampilkan semua foto dengan No. RM yang sama (termasuk foto crossmatch di Data Pasien). */
  queryByNoRm?: boolean;
  uid: string;
  staffName: string;
  canEdit: boolean;
  compact?: boolean;
}

export function LabAttachmentPanel({
  ownerType,
  ownerId,
  noRm,
  namaPasien,
  categories,
  queryByNoRm = false,
  uid,
  staffName,
  canEdit,
  compact = false,
}: LabAttachmentPanelProps) {
  const [items, setItems] = useState<LabAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [category, setCategory] = useState<AttachmentCategory>(categories[0]);
  const [keterangan, setKeterangan] = useState('');
  const [uploading, setUploading] = useState(false);

  const [previewItem, setPreviewItem] = useState<LabAttachment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LabAttachment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const rows = queryByNoRm
        ? await fetchAttachmentsByRm(noRm)
        : await fetchAttachmentsByOwner(ownerId);
      setItems(rows);
    } catch (err) {
      setErrorMsg(extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [ownerId, noRm, queryByNoRm]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await uploadLabAttachment({
        ownerType,
        ownerId,
        noRm,
        namaPasien,
        category,
        file,
        keterangan,
        uploadedBy: staffName,
        uid,
      });
      setKeterangan('');
      setSuccessMsg(`Foto "${ATTACHMENT_CATEGORY_LABELS[category]}" berhasil diunggah.`);
      await loadItems();
    } catch (err) {
      setErrorMsg(extractFriendlyError(err));
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await deleteLabAttachment(deleteTarget.id);
      setDeleteTarget(null);
      setSuccessMsg('Foto lampiran berhasil dihapus.');
      await loadItems();
    } catch (err) {
      setErrorMsg(extractFriendlyError(err));
    } finally {
      setDeleting(false);
    }
  };

  const handleDownload = (item: LabAttachment) => {
    if (!isSafeImageDataUrl(item.dataUrl)) return;
    const link = document.createElement('a');
    link.href = item.dataUrl;
    link.download = `${item.noRm}_${item.category}_${item.fileName}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
          <div className={`grid gap-3 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 md:grid-cols-3'}`}>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jenis Dokumen / Foto
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AttachmentCategory)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {ATTACHMENT_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div className={compact ? '' : 'md:col-span-2'}>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Keterangan Singkat (Opsional)
              </label>
              <input
                type="text"
                maxLength={300}
                value={keterangan}
                onChange={(e) => setKeterangan(e.target.value)}
                placeholder="Contoh: Gel card mayor (-), DCT positif +2, dll."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {uploading ? (
                <>Mengompresi &amp; Mengunggah...</>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  Pilih Foto / Ambil Gambar
                </>
              )}
            </button>
            <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
              <Camera className="w-3 h-3" />
              Format JPG, PNG, WebP (dikompresi otomatis agar cepat dimuat).
            </span>
          </div>
        </div>
      )}

      {successMsg && (
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {successMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-xs text-slate-500">Memuat lampiran foto...</div>
      ) : items.length === 0 ? (
        <div className="py-8 px-4 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 space-y-1">
          <ImageIcon className="w-6 h-6 text-slate-300 mx-auto" />
          <p>Belum ada foto hasil yang diunggah.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
            >
              <button
                type="button"
                onClick={() => setPreviewItem(item)}
                className="relative aspect-[4/3] bg-slate-100 overflow-hidden group cursor-pointer"
              >
                {isSafeImageDataUrl(item.dataUrl) ? (
                  <img
                    src={item.dataUrl}
                    alt={ATTACHMENT_CATEGORY_LABELS[item.category]}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                )}
                <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition-colors flex items-center justify-center">
                  <ZoomIn className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
              </button>

              <div className="p-3 flex-1 flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 leading-tight">
                    {ATTACHMENT_CATEGORY_LABELS[item.category]}
                  </span>
                  <span className="text-[10px] font-mono text-slate-500 shrink-0">
                    {formatBytes(item.sizeBytes)}
                  </span>
                </div>
                {item.keterangan && (
                  <p className="text-[11px] text-slate-600 leading-snug">{item.keterangan}</p>
                )}
                <p className="text-[10px] text-slate-400 mt-auto">
                  Oleh {item.uploadedBy}
                  {queryByNoRm && (
                    <span className="ml-1">
                      · {item.ownerType === 'crossmatch' ? 'Dari Crossmatch' : 'Data Pasien'}
                    </span>
                  )}
                </p>

                <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => handleDownload(item)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    Unduh
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-red-700 border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Lightbox Preview */}
      {previewItem && isSafeImageDataUrl(previewItem.dataUrl) && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="bg-white rounded-xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-slate-900 truncate">
                  {ATTACHMENT_CATEGORY_LABELS[previewItem.category]}
                </h4>
                <p className="text-xs text-slate-500 truncate">
                  {previewItem.namaPasien} · RM {previewItem.noRm}
                  {previewItem.keterangan ? ` · ${previewItem.keterangan}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownload(previewItem)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                  aria-label="Tutup pratinjau foto"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 flex items-center justify-center p-4">
              <img
                src={previewItem.dataUrl}
                alt={ATTACHMENT_CATEGORY_LABELS[previewItem.category]}
                className="max-h-[72vh] w-auto object-contain rounded-lg shadow-sm"
              />
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[70] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-5 space-y-4">
            <h4 className="text-sm font-semibold text-slate-900">Hapus Foto Lampiran?</h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Foto <strong>{ATTACHMENT_CATEGORY_LABELS[deleteTarget.category]}</strong> ini akan
              dihapus permanen dari sistem.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-3 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
