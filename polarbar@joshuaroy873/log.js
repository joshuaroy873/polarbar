// Logging helpers. Everything is prefixed with [polarbar] so that
//   journalctl --user -f | grep -i polarbar
// shows it.

export function info(msg) {
    console.log(`[polarbar] ${msg}`);
}

export function warn(msg) {
    console.warn(`[polarbar] ${msg}`);
}

export function error(msg, e) {
    const detail = e ? `: ${e.message ?? e}\n${e.stack ?? ''}` : '';
    console.error(`[polarbar] ${msg}${detail}`);
}

/** Run fn; if it throws, log it and carry on. Returns fn's result or undefined. */
export function safe(what, fn) {
    try {
        return fn();
    } catch (e) {
        error(`${what} failed`, e);
        return undefined;
    }
}
