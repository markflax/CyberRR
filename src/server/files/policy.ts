/** Size policy for uploaded files. The type policy (the allowlist) is in sniff.ts. */

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Multipart framing and the other form fields on top of the file itself. */
export const UPLOAD_OVERHEAD_BYTES = 256 * 1024;
