import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requireAuth } from "../../middleware/auth";
import { sendData } from "../../lib/http";
import { globalSearch } from "./search.service";

export const searchRouter = Router();

searchRouter.get(
  "/",
  requireAuth,
  validate(
    z.object({
      q: z.string().trim().min(1).max(200),
      perGroup: z.coerce.number().int().min(1).max(20).default(5),
    }),
    "query",
  ),
  asyncHandler(async (req, res) => {
    const { q, perGroup } = req.validatedQuery as { q: string; perGroup: number };
    sendData(res, await globalSearch(q, perGroup));
  }),
);
