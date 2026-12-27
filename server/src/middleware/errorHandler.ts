import { Request, Response, NextFunction } from 'express';
import { AppError } from '../lib/app-error.js';

export interface ErrorResponse {
    error: string;
    message: string;
    stack?: string;
    details?: any;
}

export const errorHandler = (
    err: Error | AppError,
    req: Request,
    res: Response,
    _next: NextFunction
) => {
    let statusCode = 500;
    let message = 'Internal Server Error';
    let details = undefined;

    if (err instanceof AppError) {
        statusCode = err.statusCode;
        message = err.message;
        details = err.details;
    } else if (err.name === 'ValidationError') {
        statusCode = 400;
        message = 'Validation Error';
    } else if (err.name === 'UnauthorizedError') {
        statusCode = 401;
        message = 'Unauthorized';
    } else if (err.name === 'JsonWebTokenError') {
        statusCode = 401;
        message = 'Invalid token';
    } else if (err.name === 'TokenExpiredError') {
        statusCode = 401;
        message = 'Token expired';
    }

    const response: ErrorResponse = {
        error: err.name || 'Error',
        message,
    };

    if (details) {
        response.details = details;
    }

    // Attach seat-limit metadata for 402 responses so the client can open the upgrade flow
    if (statusCode === 402 && (err as any).requiresUpgrade) {
        (response as any).requiresUpgrade = true;
        (response as any).currentCount    = (err as any).currentCount;
        (response as any).limit           = (err as any).limit;
    }

    // Include stack trace in development
    if (process.env.NODE_ENV === 'development') {
        response.stack = err.stack;
    }

    console.error('Error:', {
        statusCode,
        message,
        stack: err.stack,
        path: req.path,
        method: req.method,
    });

    res.status(statusCode).json(response);
};
