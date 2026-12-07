import { z } from "zod";

import { DEFAULT_QAWOLF_BASE_URL } from "./constants.js";

export const TeamConfigSchema = z.object({
  apiKey: z.string().trim().min(1, "QA Wolf API key is required."),
  baseUrl: z
    .string()
    .trim()
    .url("Base URL must be a valid http or https URL.")
    .refine(
      (value) => value.startsWith("http://") || value.startsWith("https://"),
      "Base URL must start with http:// or https://.",
    )
    .default(DEFAULT_QAWOLF_BASE_URL),
  workspaceId: z.string().trim().optional().default(""),
});

export type TeamConfig = z.infer<typeof TeamConfigSchema>;
export type TeamConfigInput = z.input<typeof TeamConfigSchema>;
