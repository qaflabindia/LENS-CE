import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/auth.service.js';

export const register = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await AuthService.register(req.body);
        res.status(201).json({
            status: 'success',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

export const selfSignupInitiate = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await AuthService.initiateSelfSignup(req.body);
        res.status(202).json({
            status: 'success',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

export const selfSignupVerify = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { email, otp } = req.body;
        const result = await AuthService.verifySelfSignup(email, otp);
        res.status(201).json({
            status: 'success',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

export const selfSignupResend = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { email } = req.body;
        const result = await AuthService.resendSelfSignupOtp(email);
        res.status(200).json({
            status: 'success',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

export const login = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { email, password } = req.body;
        const result = await AuthService.login(email, password);
        res.status(200).json({
            status: 'success',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

export const refreshToken = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { refreshToken } = req.body;

        if (!refreshToken) {
            res.status(401).json({
                status: 'error',
                message: 'Refresh token is required'
            });
            return;
        }

        const result = await AuthService.refreshAccessToken(refreshToken);
        res.status(200).json({
            status: 'success',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

export const logout = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const refreshToken = typeof req.body?.refreshToken === 'string'
            ? req.body.refreshToken
            : undefined;
        await AuthService.logout(refreshToken);
        res.status(200).json({
            status: 'success',
            message: 'Logged out successfully',
        });
    } catch (error) {
        next(error);
    }
};

export const forgotPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { email } = req.body;
        if (!email || typeof email !== 'string') {
            res.status(400).json({ status: 'error', message: 'Email is required' });
            return;
        }
        await AuthService.forgotPassword(email);
        // Always 200 — never reveal whether the email exists
        res.status(200).json({ status: 'success', message: 'If that email is registered, a reset link has been sent.' });
    } catch (error) {
        next(error);
    }
};

export const resetPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { token, password } = req.body;
        if (!token || typeof token !== 'string') {
            res.status(400).json({ status: 'error', message: 'Reset token is required' });
            return;
        }
        if (!password || typeof password !== 'string' || password.length < 8) {
            res.status(400).json({ status: 'error', message: 'Password must be at least 8 characters' });
            return;
        }
        await AuthService.resetPassword(token, password);
        res.status(200).json({ status: 'success', message: 'Password updated successfully' });
    } catch (error) {
        next(error);
    }
};
