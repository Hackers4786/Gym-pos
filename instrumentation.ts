// WhatsApp uses Node-only dependencies and runs in its own worker process.
// Do not import it from instrumentation: Next also bundles this hook for Edge.
export function register() {}
