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

import { defineStore } from 'pinia';
import { isTauri } from '@/libs/Consts';
import {
    beginMicrosoftLogin,
    cancelPendingMicrosoftLogin,
    clearMicrosoftSession,
    completeMicrosoftDesktopCallback,
    consumeMicrosoftBootstrapError,
    hasPendingMicrosoftLogin,
    isMicrosoftAuthConfigured,
    isMicrosoftAuthSupported,
    isMicrosoftDesktopCallbackUrl,
    loadMicrosoftSession,
    MicrosoftAuthError,
    refreshMicrosoftSession,
    toMicrosoftAuthError,
    type MicrosoftAccount,
    type MicrosoftAuthErrorCode,
    type MicrosoftSession,
} from '@/libs/microsoft/auth';

export interface MicrosoftAuthErrorState {
    code: MicrosoftAuthErrorCode;
    detail?: string;
}

const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

let initPromise: Promise<void> | null = null;
let loginTimeout: ReturnType<typeof setTimeout> | null = null;
let deepLinkChain: Promise<void> = Promise.resolve();

export default defineStore('microsoft-auth', {
    state: () => ({
        initialized: false,
        loading: false,
        account: null as MicrosoftAccount | null,
        expiresAt: 0,
        error: null as MicrosoftAuthErrorState | null,
    }),
    getters: {
        isLoggedIn: state => state.account !== null,
        isSupported: () => isMicrosoftAuthSupported(),
        isConfigured: () => isMicrosoftAuthConfigured(),
        displayName: state =>
            state.account?.name || state.account?.username || '',
    },
    actions: {
        async init() {
            if (this.initialized) return;
            if (initPromise) return initPromise;
            initPromise = (async () => {
                if (isTauri) {
                    try {
                        await this.setupDesktopDeepLink();
                    } catch (error) {
                        console.error(
                            'Failed to initialize deep-link listener',
                            error,
                        );
                    }
                }
                const session = await loadMicrosoftSession();
                if (session) {
                    this.applySession(session);
                }
                const bootError = consumeMicrosoftBootstrapError();
                if (bootError) {
                    this.error = {
                        code: bootError.code,
                        detail: bootError.detail,
                    };
                }
                this.initialized = true;
            })();
            try {
                await initPromise;
            } finally {
                initPromise = null;
            }
        },

        applySession(session: MicrosoftSession) {
            this.account = session.account;
            this.expiresAt = session.expiresAt;
        },

        async setupDesktopDeepLink() {
            const { onOpenUrl, getCurrent } =
                await import('@tauri-apps/plugin-deep-link');
            await onOpenUrl(urls => {
                for (const url of urls) {
                    this.queueDesktopDeepLink(url);
                }
            });
            const current = await getCurrent();
            if (current) {
                for (const url of current) {
                    this.queueDesktopDeepLink(url);
                }
            }
        },

        queueDesktopDeepLink(url: string) {
            deepLinkChain = deepLinkChain.then(() =>
                this.handleDesktopDeepLink(url),
            );
        },

        async handleDesktopDeepLink(url: string) {
            if (!isMicrosoftDesktopCallbackUrl(url)) return;
            if (!(await hasPendingMicrosoftLogin())) return;
            try {
                const session = await completeMicrosoftDesktopCallback(url);
                this.applySession(session);
                this.error = null;
                this.finishLogin();
            } catch (error) {
                const err = toMicrosoftAuthError(error);
                this.error = { code: err.code, detail: err.detail };
                this.finishLogin();
            }
        },

        startLoginTimeout() {
            if (loginTimeout) clearTimeout(loginTimeout);
            loginTimeout = setTimeout(() => {
                loginTimeout = null;
                this.loading = false;
            }, LOGIN_TIMEOUT_MS);
        },

        finishLogin() {
            if (loginTimeout) {
                clearTimeout(loginTimeout);
                loginTimeout = null;
            }
            this.loading = false;
        },

        async login() {
            if (this.loading) return;
            this.error = null;
            this.loading = true;
            try {
                await beginMicrosoftLogin();
                if (isTauri) {
                    this.startLoginTimeout();
                }
            } catch (error) {
                const err = toMicrosoftAuthError(error);
                this.error = { code: err.code, detail: err.detail };
                this.loading = false;
            }
        },

        async cancelLogin() {
            await cancelPendingMicrosoftLogin();
            this.error = null;
            this.finishLogin();
        },

        async logout() {
            if (loginTimeout) {
                clearTimeout(loginTimeout);
                loginTimeout = null;
            }
            this.loading = false;
            this.error = null;
            this.account = null;
            this.expiresAt = 0;
            await clearMicrosoftSession();
        },

        async getAccessToken(forceRefresh = false): Promise<string> {
            const session = await loadMicrosoftSession();
            if (!session) {
                this.account = null;
                this.expiresAt = 0;
                throw new MicrosoftAuthError('session-expired');
            }
            if (!forceRefresh && session.expiresAt - 60 * 1000 > Date.now()) {
                return session.accessToken;
            }
            try {
                const updated = await refreshMicrosoftSession(session);
                this.applySession(updated);
                return updated.accessToken;
            } catch (error) {
                const err = toMicrosoftAuthError(error);
                if (err.code === 'session-expired') {
                    await clearMicrosoftSession();
                    this.account = null;
                    this.expiresAt = 0;
                }
                throw err;
            }
        },
    },
});
