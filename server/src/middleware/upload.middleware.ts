import multer, { MulterError } from 'multer';
import path from 'node:path';
import { Request, Response, NextFunction } from 'express';
import { AppError } from '../lib/app-error.js';
import { ensureTenantSharedPaths } from '../agents/capabilities/handlers/shared-paths.js';

const EXCEL_EXTENSIONS = new Set(['.xlsx', '.xls', '.csv']);

const _upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024, // 5 MB
        files: 1,
    },
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const extOk = EXCEL_EXTENSIONS.has(ext);

        if (extOk) {
            cb(null, true);
        } else {
            cb(new Error(`File extension "${ext || '(none)'}" is not allowed — upload a .xlsx, .xls, or .csv file`));
        }
    },
});

const SHARED_EXTENSIONS = new Set([
    '.xlsx', '.xls', '.csv', '.json', '.txt', '.pdf',
    '.md', '.rtf', '.doc', '.docx',
]);

const _sharedUpload = multer({
    storage: multer.diskStorage({
        destination: (req, _file, cb) => {
            if (!req.user?.orgId) {
                cb(new Error('Tenant context is required for shared uploads'), '');
                return;
            }
            ensureTenantSharedPaths(req.user.orgId)
                .then((paths) => cb(null, paths.exports))
                .catch((error: Error) => cb(error, ''));
        },
        filename: (_req, file, cb) => {
            const ext = path.extname(file.originalname).toLowerCase();
            const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
            const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            cb(null, `${base}-${ts}${ext}`);
        },
    }),
    limits: {
        fileSize: 10 * 1024 * 1024, // 10 MB
        files: 1,
    },
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (SHARED_EXTENSIONS.has(ext)) {
            cb(null, true);
        } else {
            cb(new Error(`File type "${ext || '(none)'}" is not supported — upload csv, xlsx, xls, json, txt, pdf, md, rtf, doc, or docx`));
        }
    },
});

export function sharedFileUpload(req: Request, res: Response, next: NextFunction) {
    _sharedUpload.single('file')(req, res, (err) => {
        if (!err) return next();
        if (err instanceof MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return next(new AppError('File exceeds the 10 MB limit.', 413));
            }
            return next(new AppError(`Upload error: ${err.message}`, 400));
        }
        return next(new AppError(err.message, 400));
    });
}

const _workspaceUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 50 * 1024 * 1024, // 50 MB
        files: 1,
    },
});

export function workspaceFileUpload(req: Request, res: Response, next: NextFunction) {
    _workspaceUpload.single('file')(req, res, (err) => {
        if (!err) return next();
        if (err instanceof MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return next(new AppError('File exceeds the 50 MB limit.', 413));
            }
            return next(new AppError(`Upload error: ${err.message}`, 400));
        }
        return next(new AppError(err instanceof Error ? err.message : 'Upload failed', 400));
    });
}

const AVATAR_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const _avatarUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 3 * 1024 * 1024, // 3 MB
        files: 1,
    },
    fileFilter: (_req, file, cb) => {
        if (AVATAR_MIME_TYPES.has(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Only JPEG, PNG, or WEBP images are allowed for a profile photo'));
        }
    },
});

export function avatarUpload(req: Request, res: Response, next: NextFunction) {
    _avatarUpload.single('avatar')(req, res, (err) => {
        if (!err) return next();
        if (err instanceof MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return next(new AppError('Profile photo exceeds the 3 MB limit.', 413));
            }
            return next(new AppError(`Upload error: ${err.message}`, 400));
        }
        return next(new AppError(err.message, 400));
    });
}

export function uploadSingleExcel(req: Request, res: Response, next: NextFunction) {
    _upload.single('file')(req, res, (err) => {
        if (!err) return next();

        if (err instanceof MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return next(new AppError('File exceeds the 5 MB limit — split it into smaller files.', 413));
            }
            if (err.code === 'LIMIT_FILE_COUNT') {
                return next(new AppError('Only one file may be uploaded at a time.', 400));
            }
            return next(new AppError(`Upload error: ${err.message}`, 400));
        }

        // fileFilter error
        return next(new AppError(err.message, 400));
    });
}
