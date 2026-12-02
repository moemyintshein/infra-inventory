import type { Response } from "express";
import type { ListMeta } from "@infravault/shared";

export function sendData<T>(res: Response, data: T, statusCode = 200): void {
  res.status(statusCode).json({ data });
}

export function sendCreated<T>(res: Response, data: T): void {
  sendData(res, data, 201);
}

export function sendPaginated<T>(res: Response, data: T[], meta: ListMeta): void {
  res.status(200).json({ data, meta });
}

export function sendNoContent(res: Response): void {
  res.status(204).end();
}

export function sendMessage(res: Response, message: string, statusCode = 200): void {
  res.status(statusCode).json({ data: { message } });
}
