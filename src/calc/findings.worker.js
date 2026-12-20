// Works out findings off the main thread, so the app stays responsive while
// years of data are read. Everything passed in and out is plain data.
import { findAll } from './findings';
const ctx = self;
ctx.onmessage = (e) => {
    const { id, args } = e.data;
    try {
        ctx.postMessage({ id, result: findAll(...args) });
    }
    catch (err) {
        ctx.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
    }
};
