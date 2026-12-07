import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";

export interface AuthedRequest extends Request {
  userId?: string;
  role?: string;
}

export function signToken(userId: string, role: string) {
  return jwt.sign({ sub: userId, role }, config.JWT_SECRET, { expiresIn: "30d" });
}

function readToken(req: AuthedRequest) {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return null;
  try {
    return jwt.verify(h.slice(7), config.JWT_SECRET) as { sub: string; role: string };
  } catch {
    return null;
  }
}

/** Attaches userId if a valid token is present; never blocks. */
export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const t = readToken(req);
  if (t) {
    req.userId = t.sub;
    req.role = t.role;
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const t = readToken(req);
  if (!t) return res.status(401).json({ error: "unauthorized" });
  req.userId = t.sub;
  req.role = t.role;
  next();
}
