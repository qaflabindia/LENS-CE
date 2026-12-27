import prisma from '../lib/prisma.js';
import { AppError } from '../lib/app-error.js';

export interface CreateHolidayInput {
    name: string;
    date: string | Date;
    isMandatory?: boolean;
}

export interface CreateHolidaySetInput {
    name: string;
    code?: string;
    description?: string | null;
    timezone?: string;
    isDefault?: boolean;
    holidays?: CreateHolidayInput[];
}

export interface UpdateHolidaySetInput {
    name?: string;
    code?: string;
    description?: string | null;
    timezone?: string;
    isDefault?: boolean;
}

export interface UpdateHolidayInput {
    name?: string;
    date?: string | Date;
    isMandatory?: boolean;
}

export class HolidayService {
    private static normalizeCode(name: string, customCode?: string): string {
        if (customCode && customCode.trim().length > 0) {
            return customCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
        }
        return name
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '_')
            .replace(/_+/g, '_')
            .slice(0, 32);
    }

    private static parseDate(dateInput: string | Date): Date {
        if (dateInput instanceof Date) {
            return new Date(Date.UTC(dateInput.getUTCFullYear(), dateInput.getUTCMonth(), dateInput.getUTCDate()));
        }
        const trimmed = String(dateInput).trim();
        const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
        if (!match) {
            const parsed = new Date(trimmed);
            if (Number.isNaN(parsed.getTime())) {
                throw new AppError(`Invalid holiday date: ${dateInput}`, 400);
            }
            return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
        }
        return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    }

    static async getHolidaySets(orgId: string) {
        return prisma.holidaySet.findMany({
            where: { orgId },
            include: {
                _count: {
                    select: {
                        holidays: true,
                        users: true,
                    },
                },
            },
            orderBy: [
                { isDefault: 'desc' },
                { name: 'asc' },
            ],
        });
    }

    static async getHolidaySetById(orgId: string, id: string) {
        const holidaySet = await prisma.holidaySet.findFirst({
            where: { id, orgId },
            include: {
                holidays: {
                    orderBy: { date: 'asc' },
                },
                _count: {
                    select: {
                        users: true,
                        scheduleRequests: true,
                    },
                },
            },
        });

        if (!holidaySet) {
            throw new AppError('Holiday calendar not found', 404);
        }

        return holidaySet;
    }

    static async createHolidaySet(orgId: string, input: CreateHolidaySetInput) {
        const name = input.name.trim();
        if (!name) {
            throw new AppError('Calendar name is required', 400);
        }

        const code = this.normalizeCode(name, input.code);

        return prisma.$transaction(async (tx) => {
            const existing = await tx.holidaySet.findUnique({
                where: { orgId_code: { orgId, code } },
            });
            if (existing) {
                throw new AppError(`Holiday calendar with code "${code}" already exists in this Hub`, 409);
            }

            if (input.isDefault) {
                await tx.holidaySet.updateMany({
                    where: { orgId, isDefault: true },
                    data: { isDefault: false },
                });
            }

            const holidaySet = await tx.holidaySet.create({
                data: {
                    orgId,
                    name,
                    code,
                    description: input.description ?? null,
                    timezone: input.timezone ?? 'Asia/Kolkata',
                    isDefault: Boolean(input.isDefault),
                },
            });

            if (input.holidays && input.holidays.length > 0) {
                const holidaysData = input.holidays.map((h) => ({
                    holidaySetId: holidaySet.id,
                    name: h.name.trim(),
                    date: this.parseDate(h.date),
                    isMandatory: h.isMandatory ?? true,
                }));

                await tx.holiday.createMany({
                    data: holidaysData,
                    skipDuplicates: true,
                });
            }

            return tx.holidaySet.findUnique({
                where: { id: holidaySet.id },
                include: {
                    holidays: { orderBy: { date: 'asc' } },
                    _count: { select: { users: true } },
                },
            });
        });
    }

    static async updateHolidaySet(orgId: string, id: string, input: UpdateHolidaySetInput) {
        return prisma.$transaction(async (tx) => {
            const existing = await tx.holidaySet.findFirst({
                where: { id, orgId },
            });
            if (!existing) {
                throw new AppError('Holiday calendar not found', 404);
            }

            let newCode = existing.code;
            if (input.code && input.code !== existing.code) {
                newCode = this.normalizeCode(input.name ?? existing.name, input.code);
                const duplicate = await tx.holidaySet.findUnique({
                    where: { orgId_code: { orgId, code: newCode } },
                });
                if (duplicate && duplicate.id !== id) {
                    throw new AppError(`Holiday calendar with code "${newCode}" already exists`, 409);
                }
            }

            if (input.isDefault && !existing.isDefault) {
                await tx.holidaySet.updateMany({
                    where: { orgId, isDefault: true },
                    data: { isDefault: false },
                });
            }

            return tx.holidaySet.update({
                where: { id },
                data: {
                    ...(input.name ? { name: input.name.trim() } : {}),
                    ...(input.code ? { code: newCode } : {}),
                    ...(input.description !== undefined ? { description: input.description } : {}),
                    ...(input.timezone ? { timezone: input.timezone } : {}),
                    ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
                },
                include: {
                    holidays: { orderBy: { date: 'asc' } },
                    _count: { select: { users: true } },
                },
            });
        });
    }

    static async deleteHolidaySet(orgId: string, id: string) {
        return prisma.$transaction(async (tx) => {
            const existing = await tx.holidaySet.findFirst({
                where: { id, orgId },
                include: {
                    _count: { select: { users: true } },
                },
            });

            if (!existing) {
                throw new AppError('Holiday calendar not found', 404);
            }

            if (existing._count.users > 0) {
                throw new AppError(
                    `Cannot delete holiday calendar: it is currently assigned to ${existing._count.users} user(s). Reassign them first.`,
                    400,
                );
            }

            return tx.holidaySet.delete({
                where: { id },
            });
        });
    }

    static async addHolidays(orgId: string, holidaySetId: string, holidays: CreateHolidayInput[]) {
        const set = await prisma.holidaySet.findFirst({
            where: { id: holidaySetId, orgId },
        });

        if (!set) {
            throw new AppError('Holiday calendar not found', 404);
        }

        if (holidays.length === 0) {
            return { count: 0 };
        }

        const data = holidays.map((h) => ({
            holidaySetId,
            name: h.name.trim(),
            date: this.parseDate(h.date),
            isMandatory: h.isMandatory ?? true,
        }));

        return prisma.holiday.createMany({
            data,
            skipDuplicates: true,
        });
    }

    static async updateHoliday(
        orgId: string,
        holidaySetId: string,
        holidayId: string,
        input: UpdateHolidayInput,
    ) {
        const set = await prisma.holidaySet.findFirst({
            where: { id: holidaySetId, orgId },
        });

        if (!set) {
            throw new AppError('Holiday calendar not found', 404);
        }

        const holiday = await prisma.holiday.findFirst({
            where: { id: holidayId, holidaySetId },
        });

        if (!holiday) {
            throw new AppError('Holiday not found', 404);
        }

        return prisma.holiday.update({
            where: { id: holidayId },
            data: {
                ...(input.name ? { name: input.name.trim() } : {}),
                ...(input.date ? { date: this.parseDate(input.date) } : {}),
                ...(input.isMandatory !== undefined ? { isMandatory: input.isMandatory } : {}),
            },
        });
    }

    static async deleteHoliday(orgId: string, holidaySetId: string, holidayId: string) {
        const set = await prisma.holidaySet.findFirst({
            where: { id: holidaySetId, orgId },
        });

        if (!set) {
            throw new AppError('Holiday calendar not found', 404);
        }

        const holiday = await prisma.holiday.findFirst({
            where: { id: holidayId, holidaySetId },
        });

        if (!holiday) {
            throw new AppError('Holiday not found', 404);
        }

        return prisma.holiday.delete({
            where: { id: holidayId },
        });
    }
}

