import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';

const DETAIL_ROUTES = [
    '/api/tasks',
    '/agent-delegations',
    '/api/agents/sessions',
    '/api/workflow-design',
    '/api/platform/dashboard',
];

const maskUserId = (value: string | undefined) => value ? value.slice(0, 8) : undefined;
const headerValue = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

const shouldLogDetail = (url: string, statusCode: number, duration: number) => {
    if (process.env.LENS_ACCESS_LOG_DETAIL === 'true') {
        return true;
    }
    return statusCode >= 400 || duration >= 1000 || DETAIL_ROUTES.some((route) => url.includes(route));
};

export const logger = (req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    const requestId = headerValue(req.headers['x-request-id']) || randomUUID();
    res.setHeader('X-Request-Id', requestId);

    // Log after response
    res.on('finish', () => {
        const duration = Date.now() - start;
        const { method, originalUrl } = req;
        const { statusCode } = res;


        // Color code based on status
        const statusColor = statusCode >= 500 ? '\x1b[31m' // Red
            : statusCode >= 400 ? '\x1b[33m' // Yellow
                : statusCode >= 300 ? '\x1b[36m' // Cyan
                    : '\x1b[32m'; // Green

        console.log(
            `${statusColor}${method}\x1b[0m ${originalUrl} - ${statusColor}${statusCode}\x1b[0m - ${duration}ms`
        );

        if (shouldLogDetail(originalUrl, statusCode, duration)) {
            console.log('[access]', JSON.stringify({
                requestId,
                method,
                path: req.path,
                query: req.query,
                statusCode,
                durationMs: duration,
                contentLength: res.getHeader('content-length') ?? null,
                userId: maskUserId(req.user?.id),
                role: req.user?.role,
                orgId: maskUserId(req.user?.orgId),
                tenantOverride: req.tenantContext?.isOverride ?? false,
                ip: req.ip,
                userAgent: headerValue(req.headers['user-agent']),
                referer: headerValue(req.headers.referer),
                origin: headerValue(req.headers.origin),
                clientPage: headerValue(req.headers['x-lens-client-page']),
                clientTrigger: headerValue(req.headers['x-lens-client-trigger']),
                socketEvent: headerValue(req.headers['x-lens-socket-event']),
            }));
        }
    });

    next();
};
