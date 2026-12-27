import prisma from '../lib/prisma.js';

export class AuditService {
    /**
     * Log an action in the audit trail.
     */
    static async log(data: {
        userId?: string;
        action: string;
        entityType: string;
        entityId: string;
        oldValue?: any;
        newValue?: any;
    }) {
        try {
            return await prisma.auditLog.create({
                data: {
                    userId: data.userId,
                    action: data.action,
                    entityType: data.entityType,
                    entityId: data.entityId,
                    oldValue: data.oldValue || null,
                    newValue: data.newValue || null,
                },
            });
        } catch (error) {
            console.error('Failed to create audit log:', error);
            return null;
        }
    }

    /**
     * Log a master entity change.
     */
    static async logChange(
        userId: string,
        entityType: string,
        entityId: string,
        action: 'CREATE' | 'UPDATE' | 'DELETE' | 'MEMBER_ADD' | 'MEMBER_REMOVE',
        oldValue?: any,
        newValue?: any
    ) {
        return this.log({
            userId,
            action,
            entityType,
            entityId,
            oldValue,
            newValue
        });
    }
}
