import { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';

interface DateInputProps {
  value: string;
  onChange: (isoDate: string) => void;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  id?: string;
  name?: string;
  'aria-label'?: string;
  compact?: boolean;
}

function isoToDisplay(iso: string): string {
  if (!iso) return '';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function parseDisplayToIso(display: string): string | null {
  const m = display.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatMaskedDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function DateInput({
  value,
  onChange,
  required = false,
  disabled = false,
  className = 'w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg',
  placeholder = 'dd/mm/yyyy',
  id,
  name,
  'aria-label': ariaLabel,
  compact = false,
}: DateInputProps) {
  const [text, setText] = useState<string>(() => isoToDisplay(value));
  const [focused, setFocused] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!focused) {
      setText(isoToDisplay(value));
    }
  }, [value, focused]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === '') {
      setText('');
      onChange('');
      return;
    }

    // Allow clearing slashes naturally when backspacing
    if (raw.length < text.length && text.endsWith('/') && !raw.endsWith('/')) {
      setText(raw);
      return;
    }

    const masked = formatMaskedDigits(raw);
    setText(masked);
    if (masked.length === 10) {
      const iso = parseDisplayToIso(masked);
      if (iso) {
        onChange(iso);
      }
    }
  };

  const handleBlur = () => {
    setFocused(false);
    if (text.trim() === '') {
      if (value !== '') onChange('');
      return;
    }
    const iso = parseDisplayToIso(text);
    if (iso) {
      if (iso !== value) onChange(iso);
      setText(isoToDisplay(iso));
    } else {
      setText(isoToDisplay(value));
    }
  };

  const handlePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextIso = e.target.value;
    onChange(nextIso);
    setText(isoToDisplay(nextIso));
  };

  const triggerPicker = () => {
    if (disabled || !pickerRef.current) return;
    try {
      pickerRef.current.showPicker?.();
    } catch {
      pickerRef.current.focus();
      pickerRef.current.click();
    }
  };

  return (
    <div className="relative w-full">
      <input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        aria-label={ariaLabel}
        required={required}
        disabled={disabled}
        maxLength={10}
        pattern="\d{2}/\d{2}/\d{4}"
        title="Format tanggal: dd/mm/yyyy"
        placeholder={placeholder}
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={handleBlur}
        onChange={handleTextChange}
        className={`${className} ${compact ? 'pr-7' : 'pr-8'}`}
      />
      <div
        className={`absolute inset-y-0 right-0 flex items-center ${
          compact ? 'pr-1.5' : 'pr-2'
        } ${disabled ? 'opacity-40 pointer-events-none' : ''}`}
      >
        <div className="relative w-5 h-5 flex items-center justify-center">
          <Calendar
            className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-slate-400 pointer-events-none`}
          />
          <input
            ref={pickerRef}
            type="date"
            tabIndex={-1}
            disabled={disabled}
            value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''}
            onChange={handlePickerChange}
            onClick={triggerPicker}
            aria-label={ariaLabel ? `Pilih kalender ${ariaLabel}` : 'Pilih tanggal dari kalender'}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}
