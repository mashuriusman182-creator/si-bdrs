import { X } from 'lucide-react';
import type { AttachmentCategory, AttachmentOwnerType } from '../types/bloodBank';
import { LabAttachmentPanel } from './LabAttachmentPanel';

interface LabAttachmentModalProps {
  title: string;
  subtitle: string;
  ownerType: AttachmentOwnerType;
  ownerId: string;
  noRm: string;
  namaPasien: string;
  categories: AttachmentCategory[];
  queryByNoRm?: boolean;
  uid: string;
  staffName: string;
  canEdit: boolean;
  onClose: () => void;
}

export function LabAttachmentModal({
  title,
  subtitle,
  ownerType,
  ownerId,
  noRm,
  namaPasien,
  categories,
  queryByNoRm = false,
  uid,
  staffName,
  canEdit,
  onClose,
}: LabAttachmentModalProps) {
  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 truncate">{title}</h3>
            <p className="text-xs text-slate-500 truncate mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
            aria-label="Tutup jendela foto"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          <LabAttachmentPanel
            ownerType={ownerType}
            ownerId={ownerId}
            noRm={noRm}
            namaPasien={namaPasien}
            categories={categories}
            queryByNoRm={queryByNoRm}
            uid={uid}
            staffName={staffName}
            canEdit={canEdit}
          />
        </div>
      </div>
    </div>
  );
}
