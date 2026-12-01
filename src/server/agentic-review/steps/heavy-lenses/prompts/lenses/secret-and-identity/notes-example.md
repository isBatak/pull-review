The new token check at auth.ts:40 compares with ===. Read the surrounding helper: no constant-time path anywhere in the file. The old code used timingSafeEqual, removed in this diff. Reported.
