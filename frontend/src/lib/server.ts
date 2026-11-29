/** Which server the app talks to, and the app's own identity.
 *
 * In a browser the app is served by the server itself, so the API is same-origin
 * and nothing needs configuring. In the store builds (Capacitor) there is no
 * origin server: the person enters their server's address once.
 */

import { Capacitor } from "@capacitor/core";

/** Change the product name here; it is used everywhere in the interface. */
export const APP_NAME = "Holofolio";
export const APP_VERSION = "1.0.0";

const URL_KEY = "app.serverUrl";
const TOKEN_KEY = "app.serverToken";
/** Optional build-time default, for a build that ships with a hosted server. */
const BUILT_IN: string = (import.meta.env.VITE_DEFAULT_SERVER as string | undefined) ?? "";

export const isNative: boolean = Capacitor.isNativePlatform();

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

/** The configured server origin, without a trailing slash; empty when same-origin. */
export function serverUrl(): string {
  return read(URL_KEY) || BUILT_IN;
}

export function serverToken(): string {
  return read(TOKEN_KEY);
}

const MODE_KEY = "app.mode";

/**
 * Device mode: recognition, collection and prices all run on this device and
 * no server is contacted except TCGdex for card pictures and prices. It is the
 * default in the store apps; a browser build opts in with VITE_DEVICE_MODE=1,
 * and a person can still point the app at their own server in Settings.
 */
export function deviceMode(): boolean {
  const chosen = read(MODE_KEY);
  if (chosen === "server") return false;
  if (chosen === "device") return true;
  return isNative || import.meta.env.VITE_DEVICE_MODE === "1";
}

export function setMode(mode: "device" | "server"): void {
  localStorage.setItem(MODE_KEY, mode);
}

/** A server-mode store build with no server yet must show the connect screen first. */
export function needsSetup(): boolean {
  return !deviceMode() && isNative && !serverUrl();
}

export function apiBase(): string {
  const url = serverUrl();
  return url ? `${url}/api` : "/api";
}

/** Normalise what a person types: add https://, drop paths and trailing slashes. */
export function normaliseUrl(input: string): string {
  let text = input.trim();
  if (!text) return "";
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  try {
    const url = new URL(text);
    return `${url.protocol}//${url.host}`;
  } catch {
    return "";
  }
}

export function saveServer(url: string, token: string): void {
  setMode("server");
  localStorage.setItem(URL_KEY, url);
  localStorage.setItem(TOKEN_KEY, token.trim());
}

export function forgetServer(): void {
  localStorage.removeItem(URL_KEY);
  localStorage.removeItem(TOKEN_KEY);
}

export interface ServerCheck {
  ok: boolean;
  message: string;
  cards?: number;
}

/** Try a server address and token without saving them. */
export async function checkServer(url: string, token: string): Promise<ServerCheck> {
  const base = url ? `${url}/api` : "/api";
  const headers: Record<string, string> = token ? { "X-API-Token": token.trim() } : {};
  try {
    const health = await fetch(`${base}/health`, { headers });
    if (!health.ok) return { ok: false, message: `The server answered HTTP ${health.status}.` };
    const info = (await health.json()) as { cards_indexed?: number };
    if (typeof info.cards_indexed !== "number") {
      return { ok: false, message: "That address is not a card scanner server." };
    }
    const secured = await fetch(`${base}/collection`, { headers });
    if (secured.status === 401) return { ok: false, message: "The access token is missing or wrong." };
    if (!secured.ok) return { ok: false, message: `The server answered HTTP ${secured.status}.` };
    return { ok: true, message: "Connected.", cards: info.cards_indexed };
  } catch {
    return {
      ok: false,
      message: "Could not reach that address. Check it is https://, and that this device is on the same private network.",
    };
  }
}
