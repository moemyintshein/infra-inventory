import type { Request } from "express";

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  permissions: string[];
  tokenVersion: number;
  mustChangePassword: boolean;
}

declare global {
  namespace Express {
    interface Request {
      id: string;
      user?: AuthUser;
      validatedBody?: unknown;
      validatedQuery?: unknown;
      validatedParams?: unknown;
    }
  }
}

export type ValidatedRequest<TBody = unknown, TQuery = unknown, TParams = unknown> = Request & {
  validatedBody: TBody;
  validatedQuery: TQuery;
  validatedParams: TParams;
};
