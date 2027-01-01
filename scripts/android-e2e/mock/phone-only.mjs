// Stands in for the modules of the phone that the offline store's imports reach but the runner never uses.
const nothing = async () => null;
export default { getItem: nothing, setItem: nothing, removeItem: nothing, multiRemove: nothing, multiGet: async () => [] };
export const fetch = nothing;
export const getItemAsync = nothing;
export const setItemAsync = nothing;
export const deleteItemAsync = nothing;
export const documentDirectory = '';
export const readAsStringAsync = nothing;
export const writeAsStringAsync = nothing;
export const deleteAsync = nothing;
export const getInfoAsync = nothing;
// Messages are encrypted on the phone; the store never does.
export const xchacha20poly1305 = nothing;
export const x25519 = nothing;
export const hkdf = nothing;
export const sha256 = nothing;
