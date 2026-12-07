import { runPlugin } from "./runPlugin.js";
import type { NetlifyOnSuccessArgs } from "./types.js";

export async function onSuccess(args: NetlifyOnSuccessArgs): Promise<void> {
  await runPlugin(args);
}
