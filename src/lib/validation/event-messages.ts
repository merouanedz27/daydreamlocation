import { z } from "zod";
import { isAlgerianMobile, normalizePhone } from "@/lib/phone";

/** Messages = CLÉS i18n, jamais des phrases. Voir `daydream-i18n`. */

const body = z
  .string()
  .trim()
  .min(1, { message: "errors.required" })
  .max(1000, { message: "errors.tooLong" });

const mobile = z
  .string()
  .transform(normalizePhone)
  .refine(isAlgerianMobile, { message: "errors.phoneInvalid" });

export const startEventSchema = z.object({
  id: z.string().uuid(),
  title: z
    .string()
    .trim()
    .min(1, { message: "errors.required" })
    .max(80, { message: "errors.tooLong" }),
  body,
  phones: z.array(mobile).min(1, { message: "events.errorNoRecipients" }).max(20000),
});

export const testEventSchema = z.object({ body, phone: mobile });
export const optOutSchema = z.object({ phone: mobile, out: z.boolean() });
export const campaignIdSchema = z.string().uuid();
export const campaignIdsSchema = z.array(campaignIdSchema).min(1).max(200);
