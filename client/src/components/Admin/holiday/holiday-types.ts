export interface Holiday {
    id: string;
    name: string;
    date: string;
    isMandatory: boolean;
}

export interface HolidaySet {
    id: string;
    name: string;
    code: string;
    description?: string | null;
    timezone: string;
    isDefault: boolean;
    _count: {
        holidays: number;
        users: number;
    };
    holidays?: Holiday[];
}

export interface HolidayInput {
    name: string;
    date: string;
    isMandatory: boolean;
}

export interface HolidaySetInput {
    name: string;
    code: string;
    description: string;
    timezone: string;
}

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const FIELD_LABEL = 'text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1';

export const holidayDateOnly = (h: Holiday): string => (typeof h.date === 'string' ? h.date.slice(0, 10) : '');

export function parseBulkHolidays(text: string): HolidayInput[] {
    const parsed: HolidayInput[] = [];
    for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
        const parts = line.includes('\t') ? line.split('\t') : line.split(',');
        if (parts.length < 2) continue;
        const date = parts[0].trim();
        const name = parts.slice(1).join(',').trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(date) && name.length > 0) {
            parsed.push({ name, date, isMandatory: true });
        }
    }
    return parsed;
}
