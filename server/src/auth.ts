import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { NextFunction, Request, Response } from 'express';
import { config } from './config';
import { loadDb } from './db';
import { Role, User } from './types';

export interface AuthedRequest extends Request {
  user?: User;
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const s = salt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, s, 64).toString('hex');
  return { hash, salt: s };
}

export function verifyPassword(password: string, user: User): boolean {
  const { hash } = hashPassword(password, user.passwordSalt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.passwordHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function issueToken(user: User): string {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: `${config.tokenTtlHours}h`,
  });
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string };
    const user = loadDb().users.find((u) => u.id === payload.sub && u.active);
    if (!user) {
      res.status(401).json({ error: 'Account not found or deactivated.' });
      return;
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired. Sign in again.' });
  }
}

export function requireRole(...roles: Role[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role === 'ADMIN' || roles.includes(req.user.role)) {
      next();
      return;
    }
    res.status(403).json({ error: 'You do not have permission for this action.' });
  };
}

/** Access control per service: empty serviceIds means access to every service. */
export function canAccessService(user: User, serviceId: string): boolean {
  if (user.role === 'ADMIN') return true;
  if (!user.serviceIds || user.serviceIds.length === 0) return true;
  return user.serviceIds.includes(serviceId);
}

export function visibleServiceIds(user: User): string[] | null {
  if (user.role === 'ADMIN' || !user.serviceIds || user.serviceIds.length === 0) return null; // all
  return user.serviceIds;
}

export function publicUser(u: User) {
  const { passwordHash: _h, passwordSalt: _s, ...rest } = u;
  return rest;
}
