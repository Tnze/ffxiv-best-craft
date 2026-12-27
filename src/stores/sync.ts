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
import { nextTick } from 'vue';
import useSettingsStore from '@/stores/settings';
import useGearsetsStore from '@/stores/gearsets';
import useDesignerStore from '@/stores/designer';
import useRecipeFavoritesStore from '@/stores/recipe-favorites';
import useMicrosoftAuthStore from '@/stores/microsoft-auth';
import { isTauri } from '@/libs/Consts';
import { MicrosoftAuthError } from '@/libs/microsoft/auth';
import {
    downloadDriveItem,
    getDriveItem,
    MicrosoftGraphError,
    uploadDriveItem,
    type MicrosoftTokenProvider,
} from '@/libs/microsoft/graph';

export type SyncFileName =
    | 'settings.json'
    | 'gearsets.json'
    | 'designer.json'
    | 'recipe-favorites.json';

export const SYNC_FILE_NAMES: SyncFileName[] = [
    'settings.json',
    'gearsets.json',
    'designer.json',
    'recipe-favorites.json',
];

const LOCAL_TIMES_KEY = 'bestcraft-local-file-times';

export type SyncErrorCode =
    | 'not-signed-in'
    | 'network'
    | 'unauthorized'
    | 'session-expired'
    | 'graph'
    | 'empty'
    | 'unknown';

export interface SyncErrorState {
    code: SyncErrorCode;
    detail?: string;
}

export type SyncOperation = 'upload' | 'download' | null;

class SyncError extends Error {
    constructor(
        public readonly code: SyncErrorCode,
        detail?: string,
    ) {
        super(detail ? `${code}: ${detail}` : code);
        this.name = 'SyncError';
    }
}

const pkgTauriFs = isTauri ? import('@tauri-apps/plugin-fs') : null;

function getStores() {
    return {
        settings: useSettingsStore(),
        gearsets: useGearsetsStore(),
        designer: useDesignerStore(),
        favorites: useRecipeFavoritesStore(),
    };
}

type AppStores = ReturnType<typeof getStores>;

function getLocalJson(stores: AppStores, fileName: SyncFileName): string {
    switch (fileName) {
        case 'settings.json':
            return stores.settings.toJson;
        case 'gearsets.json':
            return stores.gearsets.toJson;
        case 'designer.json':
            return stores.designer.toJson;
        case 'recipe-favorites.json':
            return stores.favorites.toJson;
    }
}

function applyLocalJson(
    stores: AppStores,
    fileName: SyncFileName,
    json: string,
): void {
    switch (fileName) {
        case 'settings.json':
            stores.settings.fromJson(json);
            break;
        case 'gearsets.json':
            stores.gearsets.fromJson(json);
            break;
        case 'designer.json':
            stores.designer.fromJson(json);
            break;
        case 'recipe-favorites.json':
            stores.favorites.fromJson(json);
            break;
    }
}

function readWebLocalTimes(): Partial<Record<SyncFileName, number>> {
    if (isTauri) return {};
    try {
        const text = window.localStorage.getItem(LOCAL_TIMES_KEY);
        if (!text) return {};
        const parsed: unknown = JSON.parse(text);
        if (typeof parsed !== 'object' || parsed === null) return {};
        const result: Partial<Record<SyncFileName, number>> = {};
        for (const fileName of SYNC_FILE_NAMES) {
            const value = (parsed as Record<string, unknown>)[fileName];
            if (typeof value === 'number') {
                result[fileName] = value;
            }
        }
        return result;
    } catch {
        return {};
    }
}

function writeWebLocalTimes(times: Partial<Record<SyncFileName, number>>) {
    if (isTauri) return;
    try {
        window.localStorage.setItem(LOCAL_TIMES_KEY, JSON.stringify(times));
    } catch {
        // Ignore storage errors
    }
}

async function readTauriLocalTime(
    fileName: SyncFileName,
): Promise<number | null> {
    try {
        const { BaseDirectory, stat } = await pkgTauriFs!;
        const info = await stat(fileName, { baseDir: BaseDirectory.AppData });
        return info.mtime ? info.mtime.getTime() : null;
    } catch {
        return null;
    }
}

function toSyncError(error: unknown): SyncErrorState {
    if (error instanceof SyncError) {
        return { code: error.code, detail: error.message };
    }
    if (error instanceof MicrosoftAuthError) {
        if (error.code === 'session-expired') {
            return { code: 'session-expired', detail: error.detail };
        }
        if (error.code === 'network') {
            return { code: 'network', detail: error.detail };
        }
        return { code: 'unauthorized', detail: error.detail ?? error.code };
    }
    if (error instanceof MicrosoftGraphError) {
        if (error.status === 401) {
            return { code: 'unauthorized', detail: error.message };
        }
        return { code: 'graph', detail: error.message };
    }
    return {
        code: 'unknown',
        detail: error instanceof Error ? error.message : String(error),
    };
}

export default defineStore('sync', {
    state: () => ({
        localTimes: {} as Partial<Record<SyncFileName, number | null>>,
        remoteTimes: {} as Partial<Record<SyncFileName, number | null>>,
        infoLoading: false,
        operation: null as SyncOperation,
        error: null as SyncErrorState | null,
    }),
    actions: {
        async refreshLocalTimes() {
            if (isTauri) {
                const next: Partial<Record<SyncFileName, number | null>> = {};
                for (const fileName of SYNC_FILE_NAMES) {
                    next[fileName] = await readTauriLocalTime(fileName);
                }
                this.localTimes = next;
                return;
            }
            const stored = readWebLocalTimes();
            const next: Partial<Record<SyncFileName, number | null>> = {};
            for (const fileName of SYNC_FILE_NAMES) {
                next[fileName] = stored[fileName] ?? null;
            }
            this.localTimes = next;
        },

        noteLocalWrite(fileName: string) {
            if (!SYNC_FILE_NAMES.includes(fileName as SyncFileName)) return;
            const name = fileName as SyncFileName;
            const now = Date.now();
            this.localTimes = { ...this.localTimes, [name]: now };
            if (!isTauri) {
                const stored = readWebLocalTimes();
                stored[name] = now;
                writeWebLocalTimes(stored);
            }
        },

        async refreshRemoteTimes() {
            const auth = useMicrosoftAuthStore();
            if (!auth.account) {
                this.remoteTimes = {};
                this.error = null;
                return;
            }
            this.infoLoading = true;
            try {
                const getToken: MicrosoftTokenProvider = forceRefresh =>
                    auth.getAccessToken(forceRefresh);
                const next: Partial<Record<SyncFileName, number | null>> = {};
                for (const fileName of SYNC_FILE_NAMES) {
                    const item = await getDriveItem(fileName, getToken);
                    const time = item?.lastModifiedDateTime
                        ? Date.parse(item.lastModifiedDateTime)
                        : NaN;
                    next[fileName] = Number.isFinite(time) ? time : null;
                }
                this.remoteTimes = next;
                this.error = null;
            } catch (error) {
                if (useMicrosoftAuthStore().account) {
                    this.error = toSyncError(error);
                }
            } finally {
                this.infoLoading = false;
            }
        },

        async uploadToCloud() {
            if (this.operation) return;
            const auth = useMicrosoftAuthStore();
            if (!auth.account) {
                this.error = { code: 'not-signed-in' };
                return;
            }
            this.operation = 'upload';
            this.error = null;
            try {
                const stores = getStores();
                const getToken: MicrosoftTokenProvider = forceRefresh =>
                    auth.getAccessToken(forceRefresh);
                const next: Partial<Record<SyncFileName, number | null>> = {};
                let missingTime = false;
                for (const fileName of SYNC_FILE_NAMES) {
                    const item = await uploadDriveItem(
                        fileName,
                        getLocalJson(stores, fileName),
                        getToken,
                    );
                    const time = item.lastModifiedDateTime
                        ? Date.parse(item.lastModifiedDateTime)
                        : NaN;
                    if (Number.isFinite(time)) {
                        next[fileName] = time;
                    } else {
                        next[fileName] = null;
                        missingTime = true;
                    }
                }
                this.remoteTimes = next;
                if (missingTime && auth.account) {
                    this.infoLoading = true;
                    try {
                        for (const fileName of SYNC_FILE_NAMES) {
                            if (next[fileName] !== null) continue;
                            const item = await getDriveItem(fileName, getToken);
                            const time = item?.lastModifiedDateTime
                                ? Date.parse(item.lastModifiedDateTime)
                                : NaN;
                            next[fileName] = Number.isFinite(time)
                                ? time
                                : null;
                        }
                        this.remoteTimes = { ...next };
                    } finally {
                        this.infoLoading = false;
                    }
                }
            } catch (error) {
                if (useMicrosoftAuthStore().account) {
                    this.error = toSyncError(error);
                }
            } finally {
                this.operation = null;
            }
        },

        async downloadFromCloud() {
            if (this.operation) return;
            const auth = useMicrosoftAuthStore();
            if (!auth.account) {
                this.error = { code: 'not-signed-in' };
                return;
            }
            this.operation = 'download';
            this.error = null;
            try {
                const stores = getStores();
                const getToken: MicrosoftTokenProvider = forceRefresh =>
                    auth.getAccessToken(forceRefresh);
                const next: Partial<Record<SyncFileName, number | null>> = {};
                let downloaded = 0;
                for (const fileName of SYNC_FILE_NAMES) {
                    const item = await getDriveItem(fileName, getToken);
                    if (!item) {
                        next[fileName] = null;
                        continue;
                    }
                    const time = item.lastModifiedDateTime
                        ? Date.parse(item.lastModifiedDateTime)
                        : NaN;
                    next[fileName] = Number.isFinite(time) ? time : null;
                    try {
                        const json = await downloadDriveItem(
                            fileName,
                            getToken,
                        );
                        applyLocalJson(stores, fileName, json);
                        downloaded++;
                    } catch (error) {
                        if (
                            error instanceof MicrosoftGraphError &&
                            error.status === 404
                        ) {
                            continue;
                        }
                        throw error;
                    }
                }
                this.remoteTimes = next;
                await nextTick();
                if (downloaded === 0) {
                    throw new SyncError('empty');
                }
            } catch (error) {
                if (useMicrosoftAuthStore().account) {
                    this.error = toSyncError(error);
                }
            } finally {
                this.operation = null;
            }
        },
    },
});
