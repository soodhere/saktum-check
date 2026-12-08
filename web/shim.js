export const createHash = () => { throw new Error("not available in the browser"); };
export const sign = () => { throw new Error("not available in the browser"); };
export const verify = sign; export const randomUUID = () => crypto.randomUUID(); export const generateKeyPairSync = sign; export const createPublicKey = sign; export const createPrivateKey = sign;
export const KeyObject = class {}; export const webcrypto = globalThis.crypto; export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
export default {};
export const readFileSync = sign, writeFileSync = sign, existsSync = () => false, mkdirSync = sign, statSync = sign, readdirSync = () => [], chmodSync = sign;
export const homedir = () => "", platform = () => "browser", tmpdir = () => "", hostname = () => "browser";
export const join = (...a) => a.join("/"), dirname = (p) => p.split("/").slice(0, -1).join("/"), resolve = (...a) => a.join("/"), basename = (p) => p.split("/").pop();
export const spawnSync = sign, execFileSync = sign;
