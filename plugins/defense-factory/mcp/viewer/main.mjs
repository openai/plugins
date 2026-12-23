import { serve } from "./server.mjs";

// Do not enable this entry point in the marketplace until the trusted
// profile and repository consent provider is available.
await serve(() => undefined);
