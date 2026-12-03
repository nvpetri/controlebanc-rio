import { validSettings, type Settings } from "./pluggy-settings";

const encoder = new TextEncoder();
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));

async function key(material: string) {
  const raw = decode(material);
  if (raw.length !== 32) throw new Error("Chave inválida.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt","decrypt"]);
}

function scope(owner: string) {
  return encoder.encode("contas-em-dia:pluggy:v1:" + owner);
}

export async function seal(settings: Settings, material: string, owner: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = encoder.encode(JSON.stringify(settings));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: scope(owner) }, await key(material), data);
  return `v1.${encode(iv)}.${encode(new Uint8Array(sealed))}`;
}

export async function unseal(payload: string, material: string, owner: string): Promise<Settings> {
  const [version, iv, data, extra] = payload.split(".");
  if (version !== "v1" || !iv || !data || extra !== undefined) throw new Error("Formato inválido.");
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(iv), additionalData: scope(owner) }, await key(material), decode(data));
  const settings: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!validSettings(settings)) throw new Error("Configuração inválida.");
  return settings;
}
