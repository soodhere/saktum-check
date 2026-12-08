// Browser stand-ins for modules the exposure check does not need (tool analysis, receipts, drafts). Only the names
// that v021/scanconfig import are provided; anything else throws if ever called in the page.
import { packageLookalike } from "../packages/testkit-core/src/packages-check.js";
const unavailable = () => { throw new Error("not available in the browser check"); };
export const HIDDEN_INSTRUCTION: RegExp[] = [];
export const contextCost = unavailable;
export const verifyReceiptsWithTrust = unavailable;
export const draftTools = unavailable;
export const lookalikeOf = (name: string): string | undefined => packageLookalike({ ecosystem: "npm", name });
export const evaluatePolicy = unavailable;
