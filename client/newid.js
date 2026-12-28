// An id made here for a press or a scan: sent twice, the server counts it once (door-list.js SCAN_ID).
export const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
