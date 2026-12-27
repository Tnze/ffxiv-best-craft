<!--
    This file is part of BestCraft.
    Copyright (C) 2026 Tnze

    BestCraft is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published
    by the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    BestCraft is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.
-->

<script setup lang="ts">
import { computed, watch } from 'vue';
import { ElDialog, ElButton, ElText, ElAlert } from 'element-plus';
import { useFluent } from 'fluent-vue';
import useSyncStore, {
    SYNC_FILE_NAMES,
    type SyncFileName,
} from '@/stores/sync';

const props = defineProps<{
    modelValue: boolean;
}>();

const emit = defineEmits<{
    (e: 'update:modelValue', value: boolean): void;
}>();

const { $t } = useFluent();
const syncStore = useSyncStore();

const SYNC_FILE_LABEL_KEYS: Record<SyncFileName, string> = {
    'settings.json': 'sync-file-settings',
    'gearsets.json': 'sync-file-gearsets',
    'designer.json': 'sync-file-designer',
    'recipe-favorites.json': 'sync-file-recipe-favorites',
};

const syncFileRows = computed(() =>
    SYNC_FILE_NAMES.map(fileName => ({
        fileName,
        labelKey: SYNC_FILE_LABEL_KEYS[fileName],
        localTime: syncStore.localTimes[fileName] ?? null,
        remoteTime: syncStore.remoteTimes[fileName] ?? null,
    })),
);

const syncErrorText = computed(() => {
    const err = syncStore.error;
    if (!err) return '';
    const keys: Record<string, string> = {
        'not-signed-in': 'sync-error-not-signed-in',
        network: 'sync-error-network',
        unauthorized: 'sync-error-unauthorized',
        'session-expired': 'sync-error-session-expired',
        graph: 'sync-error-graph',
        empty: 'sync-error-empty',
        unknown: 'sync-error-unknown',
    };
    const base = $t(keys[err.code] ?? 'sync-error-unknown');
    return err.detail ? `${base} (${err.detail})` : base;
});

function formatSyncTime(time: number | null): string {
    return time ? new Date(time).toLocaleString() : '—';
}

async function refreshSyncInfo() {
    await syncStore.refreshLocalTimes();
    await syncStore.refreshRemoteTimes();
}

watch(
    () => props.modelValue,
    visible => {
        if (visible) {
            void refreshSyncInfo();
        }
    },
);
</script>

<template>
    <el-dialog
        :model-value="props.modelValue"
        :title="$t('sync-dialog-title')"
        width="560px"
        @update:model-value="emit('update:modelValue', $event)"
    >
        <div class="sync-dialog">
            <div class="sync-table">
                <div class="sync-row sync-row-header">
                    <span>{{ $t('sync-file') }}</span>
                    <span>{{ $t('sync-local-time') }}</span>
                    <span>{{ $t('sync-remote-time') }}</span>
                </div>
                <div
                    v-for="row in syncFileRows"
                    :key="row.fileName"
                    class="sync-row"
                >
                    <span>{{ $t(row.labelKey) }}</span>
                    <span>{{ formatSyncTime(row.localTime) }}</span>
                    <span>{{ formatSyncTime(row.remoteTime) }}</span>
                </div>
            </div>
            <div class="sync-actions">
                <el-button
                    type="primary"
                    :loading="syncStore.operation === 'upload'"
                    :disabled="
                        syncStore.operation !== null || syncStore.infoLoading
                    "
                    @click="syncStore.uploadToCloud()"
                >
                    {{ $t('sync-upload') }}
                </el-button>
                <el-button
                    :loading="syncStore.operation === 'download'"
                    :disabled="
                        syncStore.operation !== null || syncStore.infoLoading
                    "
                    @click="syncStore.downloadFromCloud()"
                >
                    {{ $t('sync-download') }}
                </el-button>
                <el-text v-if="syncStore.infoLoading" size="small" type="info">
                    {{ $t('sync-info-loading') }}
                </el-text>
            </div>
            <el-text size="small" type="info">
                {{ $t('sync-manual-note') }}
            </el-text>
            <el-alert
                v-if="syncStore.error"
                :title="syncErrorText"
                type="error"
                :closable="false"
                show-icon
            />
        </div>
    </el-dialog>
</template>

<style scoped>
.sync-dialog {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.sync-table {
    width: 100%;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    overflow: hidden;
    font-size: 13px;
}

.sync-row {
    display: grid;
    grid-template-columns: 1.2fr 1fr 1fr;
    gap: 12px;
    padding: 6px 10px;
}

.sync-row + .sync-row {
    border-top: 1px solid var(--el-border-color-lighter);
}

.sync-row-header {
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
}

.sync-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}
</style>

<fluent locale="zh-CN">
sync-dialog-title = 云同步
sync-file = 文件
sync-local-time = 本地时间
sync-remote-time = 云端时间
sync-upload = 上传到云端
sync-download = 从云端下载
sync-info-loading = 正在获取云端时间…
sync-manual-note = 仅在点击上传或下载时同步，不会自动覆盖数据。请根据时间戳自行判断保留哪一份。
sync-file-settings = 设置
sync-file-gearsets = 配装
sync-file-designer = 模拟器选项
sync-file-recipe-favorites = 配方收藏
sync-error-not-signed-in = 请先登录 Microsoft 账号。
sync-error-network = 网络请求失败。
sync-error-unauthorized = 无权访问 OneDrive，请重新登录。
sync-error-session-expired = 登录已过期，请重新登录。
sync-error-graph = OneDrive 请求失败。
sync-error-empty = 云端没有可下载的数据。
sync-error-unknown = 同步操作失败。
</fluent>

<fluent locale="zh-TW">
sync-dialog-title = 雲端同步
sync-file = 檔案
sync-local-time = 本機時間
sync-remote-time = 雲端時間
sync-upload = 上傳到雲端
sync-download = 從雲端下載
sync-info-loading = 正在取得雲端時間…
sync-manual-note = 僅在點擊上傳或下載時同步，不會自動覆蓋資料。請根據時間戳自行判斷保留哪一份。
sync-file-settings = 設定
sync-file-gearsets = 配裝
sync-file-designer = 模擬器選項
sync-file-recipe-favorites = 配方收藏
sync-error-not-signed-in = 請先登入 Microsoft 帳號。
sync-error-network = 網路請求失敗。
sync-error-unauthorized = 無權存取 OneDrive，請重新登入。
sync-error-session-expired = 登入已過期，請重新登入。
sync-error-graph = OneDrive 請求失敗。
sync-error-empty = 雲端沒有可下載的資料。
sync-error-unknown = 同步操作失敗。
</fluent>

<fluent locale="en-US">
sync-dialog-title = Cloud Sync
sync-file = File
sync-local-time = Local time
sync-remote-time = Cloud time
sync-upload = Upload to Cloud
sync-download = Download from Cloud
sync-info-loading = Fetching cloud timestamps…
sync-manual-note = Data is synced only when you click Upload or Download; nothing is overwritten automatically. Compare the timestamps to decide which version to keep.
sync-file-settings = Settings
sync-file-gearsets = Gearsets
sync-file-designer = Simulator options
sync-file-recipe-favorites = Recipe favorites
sync-error-not-signed-in = Please sign in with a Microsoft account first.
sync-error-network = Network request failed.
sync-error-unauthorized = No permission to access OneDrive. Please sign in again.
sync-error-session-expired = Sign-in has expired. Please sign in again.
sync-error-graph = OneDrive request failed.
sync-error-empty = There is no data in the cloud to download.
sync-error-unknown = Sync operation failed.
</fluent>

<fluent locale="ja-JP">
sync-dialog-title = クラウド同期
sync-file = ファイル
sync-local-time = ローカル時刻
sync-remote-time = クラウド時刻
sync-upload = クラウドへアップロード
sync-download = クラウドからダウンロード
sync-info-loading = クラウドの時刻を取得しています…
sync-manual-note = アップロードまたはダウンロードをクリックしたときのみ同期され、自動で上書きされることはありません。時刻を見て保持するバージョンを判断してください。
sync-file-settings = 設定
sync-file-gearsets = 装備
sync-file-designer = シミュレーター設定
sync-file-recipe-favorites = レシピお気に入り
sync-error-not-signed-in = 先に Microsoft アカウントでログインしてください。
sync-error-network = ネットワークリクエストに失敗しました。
sync-error-unauthorized = OneDrive へのアクセス権がありません。再度ログインしてください。
sync-error-session-expired = ログインの有効期限が切れました。再度ログインしてください。
sync-error-graph = OneDrive リクエストに失敗しました。
sync-error-empty = クラウドにダウンロードできるデータがありません。
sync-error-unknown = 同期操作に失敗しました。
</fluent>
