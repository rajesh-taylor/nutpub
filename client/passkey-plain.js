// A phone with no password manager set up for passkeys (GrapheneOS as it comes: Rajesh's Pixel, 20 Dec) answers a passkey
// press with the browser's own "An unknown error occurred while talking to the credential manager". Said plainly instead.
export const NO_KEEPER = 'This phone has no password manager ready for passkeys. Set one up, or use another phone.';
export const plain = (e) => (e?.name === 'NotReadableError' || e?.name === 'UnknownError' || /credential manager/i.test(e?.message || '') ? new Error(NO_KEEPER) : e);
