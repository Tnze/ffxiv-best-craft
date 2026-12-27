// This file is part of BestCraft.
// Copyright (C) 2026 Tnze
//
// BestCraft is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published
// by the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// BestCraft is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import { sha256 } from '@noble/hashes/sha2.js';
import { isTauri, isWebsite, isYYYYGames } from '@/libs/Consts';

export const MICROSOFT_CLIENT_ID = (
    import.meta.env.VITE_MS_CLIENT_ID ?? ''
).trim();

export const MICROSOFT_AUTHORITY = 'https://login.microsoftonline.com/common';
export const MICROSOFT_AUTHORIZE_ENDPOINT = `${MICROSOFT_AUTHORITY}/oauth2/v2.0/authorize`;
export const MICROSOFT_TOKEN_ENDPOINT = `${MICROSOFT_AUTHORITY}/oauth2/v2.0/token`;

export const MICROSOFT_SCOPES = [
    'openid',
    'profile',
    'offline_access',
    'Files.ReadWrite.AppFolder',
];

export const MICROSOFT_DESKTOP_REDIRECT_URI = 'bestcraft://auth';
export const MICROSOFT_WEB_REDIRECT_URI =
    (import.meta.env.VITE_MS_WEB_REDIRECT_URI ?? '').trim() ||
    'https://tnze.yyyy.games/';

const SESSION_STORAGE_KEY = 'microsoft-auth.json';
const PENDING_STORAGE_KEY = 'microsoft-auth-pending.json';
const TAURI_SESSION_FILE = 'microsoft-auth.json';
const TAURI_PENDING_FILE = 'microsoft-auth-pending.json';
const PENDING_TTL_MS = 15 * 60 * 1000;

const pkgTauriFs = isTauri ? import('@tauri-apps/plugin-fs') : null;
const pkgTauriPath = isTauri ? import('@tauri-apps/api/path') : null;

export type MicrosoftAuthErrorCode =
    | 'not-configured'
    | 'unsupported-platform'
    | 'cancelled'
    | 'invalid-state'
    | 'missing-code'
    | 'network'
    | 'token-exchange'
    | 'invalid-token'
    | 'session-expired'
    | 'unknown';

export class MicrosoftAuthError extends Error {
    constructor(
        public readonly code: MicrosoftAuthErrorCode,
        public readonly detail?: string,
    ) {
        super(detail ? `${code}: ${detail}` : code);
        this.name = 'MicrosoftAuthError';
    }
}

export interface MicrosoftAccount {
    id: string;
    name: string;
    username: string;
}

export interface MicrosoftSession {
    account: MicrosoftAccount;
    accessToken: string;
    refreshToken: string | null;
    expiresAt: number;
    scope: string;
}

interface PendingMicrosoftLogin {
    verifier: string;
    state: string;
    nonce: string;
    redirectUri: string;
    returnHash: string;
    createdAt: number;
}

interface MicrosoftTokenResponse {
    token_type?: string;
    scope?: string;
    expires_in?: number;
    access_token?: string;
    refresh_token?: string;
    id_token?: string;
    error?: string;
    error_description?: string;
}

let bootstrapError: MicrosoftAuthError | null = null;

export function isMicrosoftAuthSupported(): boolean {
    return isTauri || (isWebsite && isYYYYGames);
}

export function isMicrosoftAuthConfigured(): boolean {
    return MICROSOFT_CLIENT_ID.length > 0;
}

export function toMicrosoftAuthError(error: unknown): MicrosoftAuthError {
    if (error instanceof MicrosoftAuthError) {
        return error;
    }
    if (error instanceof Error) {
        return new MicrosoftAuthError('unknown', error.message);
    }
    return new MicrosoftAuthError('unknown', String(error));
}

export function consumeMicrosoftBootstrapError(): MicrosoftAuthError | null {
    const error = bootstrapError;
    bootstrapError = null;
    return error;
}

async function readTauriFile(name: string): Promise<string | null> {
    try {
        const { BaseDirectory, readTextFile } = await pkgTauriFs!;
        return await readTextFile(name, { baseDir: BaseDirectory.AppData });
    } catch {
        return null;
    }
}

async function writeTauriFile(name: string, content: string): Promise<void> {
    const { BaseDirectory, writeTextFile, exists, mkdir } = await pkgTauriFs!;
    const { appDataDir } = await pkgTauriPath!;
    const appDataPath = await appDataDir();
    if (!(await exists(appDataPath))) {
        await mkdir(appDataPath, { recursive: true });
    }
    await writeTextFile(name, content, { baseDir: BaseDirectory.AppData });
}

async function removeTauriFile(name: string): Promise<void> {
    try {
        const { BaseDirectory, remove } = await pkgTauriFs!;
        await remove(name, { baseDir: BaseDirectory.AppData });
    } catch {
        // Ignore missing file
    }
}

function isMicrosoftSession(value: unknown): value is MicrosoftSession {
    if (typeof value !== 'object' || value === null) return false;
    const v = value as Record<string, unknown>;
    const account = v.account as Record<string, unknown> | undefined;
    return (
        typeof account === 'object' &&
        account !== null &&
        typeof account.id === 'string' &&
        typeof account.name === 'string' &&
        typeof account.username === 'string' &&
        typeof v.accessToken === 'string' &&
        (v.refreshToken === null || typeof v.refreshToken === 'string') &&
        typeof v.expiresAt === 'number' &&
        typeof v.scope === 'string'
    );
}

export async function loadMicrosoftSession(): Promise<MicrosoftSession | null> {
    let text: string | null;
    if (isTauri) {
        text = await readTauriFile(TAURI_SESSION_FILE);
    } else {
        try {
            text = window.localStorage.getItem(SESSION_STORAGE_KEY);
        } catch {
            text = null;
        }
    }
    if (!text) return null;
    try {
        const parsed: unknown = JSON.parse(text);
        if (isMicrosoftSession(parsed)) return parsed;
    } catch (error) {
        console.error('Invalid Microsoft auth session', error);
    }
    await clearMicrosoftSession();
    return null;
}

export async function saveMicrosoftSession(
    session: MicrosoftSession,
): Promise<void> {
    const text = JSON.stringify(session);
    if (isTauri) {
        await writeTauriFile(TAURI_SESSION_FILE, text);
    } else {
        window.localStorage.setItem(SESSION_STORAGE_KEY, text);
    }
}

export async function clearMicrosoftSession(): Promise<void> {
    if (isTauri) {
        await removeTauriFile(TAURI_SESSION_FILE);
    } else {
        try {
            window.localStorage.removeItem(SESSION_STORAGE_KEY);
        } catch {
            // Ignore storage errors
        }
    }
}

function isPendingMicrosoftLogin(
    value: unknown,
): value is PendingMicrosoftLogin {
    if (typeof value !== 'object' || value === null) return false;
    const v = value as Record<string, unknown>;
    return (
        typeof v.verifier === 'string' &&
        typeof v.state === 'string' &&
        typeof v.nonce === 'string' &&
        typeof v.redirectUri === 'string' &&
        typeof v.returnHash === 'string' &&
        typeof v.createdAt === 'number'
    );
}

async function loadPendingLogin(): Promise<PendingMicrosoftLogin | null> {
    let text: string | null;
    if (isTauri) {
        text = await readTauriFile(TAURI_PENDING_FILE);
    } else {
        try {
            text = window.sessionStorage.getItem(PENDING_STORAGE_KEY);
        } catch {
            text = null;
        }
    }
    if (!text) return null;
    try {
        const parsed: unknown = JSON.parse(text);
        if (!isPendingMicrosoftLogin(parsed)) {
            await clearPendingLogin();
            return null;
        }
        if (Date.now() - parsed.createdAt > PENDING_TTL_MS) {
            await clearPendingLogin();
            return null;
        }
        return parsed;
    } catch {
        await clearPendingLogin();
        return null;
    }
}

async function savePendingLogin(pending: PendingMicrosoftLogin): Promise<void> {
    const text = JSON.stringify(pending);
    if (isTauri) {
        await writeTauriFile(TAURI_PENDING_FILE, text);
    } else {
        window.sessionStorage.setItem(PENDING_STORAGE_KEY, text);
    }
}

async function clearPendingLogin(): Promise<void> {
    if (isTauri) {
        await removeTauriFile(TAURI_PENDING_FILE);
    } else {
        try {
            window.sessionStorage.removeItem(PENDING_STORAGE_KEY);
        } catch {
            // Ignore storage errors
        }
    }
}

export async function hasPendingMicrosoftLogin(): Promise<boolean> {
    return (await loadPendingLogin()) !== null;
}

export async function cancelPendingMicrosoftLogin(): Promise<void> {
    await clearPendingLogin();
}

function base64UrlEncode(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

function base64UrlDecode(text: string): Uint8Array {
    const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

function randomBytes(length: number): Uint8Array {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return bytes;
}

function randomToken(length = 32): string {
    return base64UrlEncode(randomBytes(length));
}

async function s256CodeChallenge(verifier: string): Promise<string> {
    const data = new TextEncoder().encode(verifier);
    return base64UrlEncode(sha256(data));
}

function decodeJwtPayload(token: string): Record<string, unknown> {
    const parts = token.split('.');
    if (parts.length < 2) {
        throw new MicrosoftAuthError('invalid-token', 'Malformed id_token');
    }
    try {
        const bytes = base64UrlDecode(parts[1]);
        const json = new TextDecoder().decode(bytes);
        const payload: unknown = JSON.parse(json);
        if (typeof payload !== 'object' || payload === null) {
            throw new Error('id_token payload is not an object');
        }
        return payload as Record<string, unknown>;
    } catch (error) {
        throw new MicrosoftAuthError(
            'invalid-token',
            error instanceof Error ? error.message : String(error),
        );
    }
}

function accountFromIdToken(token: string): MicrosoftAccount {
    const payload = decodeJwtPayload(token);
    const idValue = payload.oid ?? payload.sub;
    const usernameValue =
        payload.preferred_username ?? payload.email ?? payload.upn;
    const nameValue = payload.name ?? usernameValue;
    if (typeof idValue !== 'string' || idValue.length === 0) {
        throw new MicrosoftAuthError('invalid-token', 'Missing account id');
    }
    const username = typeof usernameValue === 'string' ? usernameValue : '';
    const name =
        typeof nameValue === 'string' && nameValue.length > 0
            ? nameValue
            : username;
    return { id: idValue, name, username };
}

export async function microsoftFetch(
    input: string,
    init?: RequestInit,
): Promise<Response> {
    try {
        if (isTauri) {
            const { fetch: tauriFetch } =
                await import('@tauri-apps/plugin-http');
            // The plugin normally injects the WebView origin, which Microsoft rejects
            // for desktop token redemption. An explicit empty Origin is removed by
            // the plugin when the `unsafe-headers` feature is enabled.
            const headers = new Headers(init?.headers);
            headers.set('Origin', '');
            return await tauriFetch(input, { ...init, headers });
        }
        return await fetch(input, init);
    } catch (error) {
        throw new MicrosoftAuthError(
            'network',
            error instanceof Error ? error.message : String(error),
        );
    }
}

async function requestToken(
    params: Record<string, string>,
): Promise<MicrosoftTokenResponse> {
    const body = new URLSearchParams({
        client_id: MICROSOFT_CLIENT_ID,
        ...params,
    });
    const response = await microsoftFetch(MICROSOFT_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
    });

    let data: MicrosoftTokenResponse;
    try {
        data = (await response.json()) as MicrosoftTokenResponse;
    } catch {
        throw new MicrosoftAuthError(
            'token-exchange',
            `HTTP ${response.status}`,
        );
    }
    if (!response.ok || data.error) {
        throw new MicrosoftAuthError(
            'token-exchange',
            data.error_description || data.error || `HTTP ${response.status}`,
        );
    }
    if (typeof data.access_token !== 'string') {
        throw new MicrosoftAuthError('token-exchange', 'Missing access_token');
    }
    return data;
}

function getRedirectUri(): string {
    return isTauri
        ? MICROSOFT_DESKTOP_REDIRECT_URI
        : MICROSOFT_WEB_REDIRECT_URI;
}

export async function beginMicrosoftLogin(): Promise<void> {
    if (!isMicrosoftAuthSupported()) {
        throw new MicrosoftAuthError('unsupported-platform');
    }
    if (!isMicrosoftAuthConfigured()) {
        throw new MicrosoftAuthError('not-configured');
    }

    const verifier = randomToken(32);
    const challenge = await s256CodeChallenge(verifier);
    const state = randomToken(16);
    const nonce = randomToken(16);
    const redirectUri = getRedirectUri();
    const returnHash = isTauri ? '' : window.location.hash || '#/settings';

    await savePendingLogin({
        verifier,
        state,
        nonce,
        redirectUri,
        returnHash,
        createdAt: Date.now(),
    });

    const authorizeUrl = new URL(MICROSOFT_AUTHORIZE_ENDPOINT);
    authorizeUrl.search = new URLSearchParams({
        client_id: MICROSOFT_CLIENT_ID,
        response_type: 'code',
        redirect_uri: redirectUri,
        response_mode: 'query',
        scope: MICROSOFT_SCOPES.join(' '),
        state,
        nonce,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
    }).toString();

    if (isTauri) {
        const { openUrl } = await import('@tauri-apps/plugin-opener');
        await openUrl(authorizeUrl.toString());
    } else {
        window.location.assign(authorizeUrl.toString());
    }
}

async function createSessionFromTokenResponse(
    data: MicrosoftTokenResponse,
    pending: PendingMicrosoftLogin,
): Promise<MicrosoftSession> {
    if (typeof data.id_token !== 'string') {
        throw new MicrosoftAuthError('invalid-token', 'Missing id_token');
    }
    const claims = decodeJwtPayload(data.id_token);
    if (typeof claims.nonce === 'string' && claims.nonce !== pending.nonce) {
        throw new MicrosoftAuthError('invalid-token', 'Nonce mismatch');
    }
    const account = accountFromIdToken(data.id_token);
    return {
        account,
        accessToken: data.access_token!,
        refreshToken: data.refresh_token ?? null,
        expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
        scope: data.scope ?? MICROSOFT_SCOPES.join(' '),
    };
}

async function completeMicrosoftCallback(
    callbackUrl: URL,
): Promise<MicrosoftSession> {
    const pending = await loadPendingLogin();
    if (!pending) {
        throw new MicrosoftAuthError('invalid-state', 'No pending login');
    }
    const state = callbackUrl.searchParams.get('state');
    if (state && state !== pending.state) {
        await clearPendingLogin();
        throw new MicrosoftAuthError('invalid-state');
    }
    if (pending.redirectUri !== getRedirectUri()) {
        await clearPendingLogin();
        throw new MicrosoftAuthError('invalid-state', 'Redirect URI mismatch');
    }

    const error = callbackUrl.searchParams.get('error');
    if (error) {
        await clearPendingLogin();
        throw new MicrosoftAuthError(
            'cancelled',
            callbackUrl.searchParams.get('error_description') ?? error,
        );
    }
    if (!state || state !== pending.state) {
        await clearPendingLogin();
        throw new MicrosoftAuthError('invalid-state');
    }
    const code = callbackUrl.searchParams.get('code');
    if (!code) {
        await clearPendingLogin();
        throw new MicrosoftAuthError('missing-code');
    }

    await clearPendingLogin();
    const data = await requestToken({
        grant_type: 'authorization_code',
        code,
        redirect_uri: pending.redirectUri,
        code_verifier: pending.verifier,
    });
    const session = await createSessionFromTokenResponse(data, pending);
    await saveMicrosoftSession(session);
    return session;
}

export function isMicrosoftDesktopCallbackUrl(url: string | URL): boolean {
    try {
        const parsed = typeof url === 'string' ? new URL(url) : url;
        return (
            parsed.protocol === 'bestcraft:' &&
            parsed.hostname === 'auth' &&
            (parsed.pathname === '' || parsed.pathname === '/')
        );
    } catch {
        return false;
    }
}

export async function completeMicrosoftDesktopCallback(
    url: string | URL,
): Promise<MicrosoftSession> {
    const parsed = typeof url === 'string' ? new URL(url) : url;
    if (!isMicrosoftDesktopCallbackUrl(parsed)) {
        throw new MicrosoftAuthError('invalid-state', 'Invalid callback URL');
    }
    return completeMicrosoftCallback(parsed);
}

export function hasMicrosoftWebCallback(): boolean {
    const params = new URL(window.location.href).searchParams;
    return params.has('code') || params.has('error');
}

export async function handleMicrosoftWebCallback(): Promise<void> {
    const url = new URL(window.location.href);
    const pending = await loadPendingLogin();
    const returnHash = pending?.returnHash || window.location.hash || '#/';
    if (pending) {
        try {
            await completeMicrosoftCallback(url);
        } catch (error) {
            bootstrapError = toMicrosoftAuthError(error);
        }
    }
    for (const key of [
        'code',
        'state',
        'error',
        'error_description',
        'session_state',
        'client_info',
    ]) {
        url.searchParams.delete(key);
    }
    const cleanedUrl = `${url.pathname}${url.search}${returnHash}`;
    window.history.replaceState(null, '', cleanedUrl);
}

export async function refreshMicrosoftSession(
    session: MicrosoftSession,
): Promise<MicrosoftSession> {
    if (!session.refreshToken) {
        throw new MicrosoftAuthError('session-expired');
    }
    let data: MicrosoftTokenResponse;
    try {
        data = await requestToken({
            grant_type: 'refresh_token',
            refresh_token: session.refreshToken,
        });
    } catch (error) {
        const err = toMicrosoftAuthError(error);
        if (err.code === 'token-exchange') {
            throw new MicrosoftAuthError('session-expired', err.detail);
        }
        throw err;
    }
    const account =
        typeof data.id_token === 'string'
            ? accountFromIdToken(data.id_token)
            : session.account;
    const updated: MicrosoftSession = {
        account,
        accessToken: data.access_token!,
        refreshToken: data.refresh_token ?? session.refreshToken,
        expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
        scope: data.scope ?? session.scope,
    };
    await saveMicrosoftSession(updated);
    return updated;
}
