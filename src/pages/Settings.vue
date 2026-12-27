<!--
    This file is part of BestCraft.
    Copyright (C) 2026  Tnze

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
import { computed, ref, onActivated } from 'vue';
import {
    ElScrollbar,
    ElForm,
    ElFormItem,
    ElSelect,
    ElOption,
    ElButton,
    ElLink,
    ElRadioGroup,
    ElRadioButton,
    ElDialog,
    ElText,
    ElInputNumber,
    ElAlert,
    ElTag,
} from 'element-plus';
import { useFluent } from 'fluent-vue';
import useSettingsStore, { dataSourceList } from '@/stores/settings';
import useMicrosoftAuthStore from '@/stores/microsoft-auth';
import { languages } from '../lang';
import { useColorMode } from '@vueuse/core';
import { isTauri, isWebsite, isYYYYGames } from '@/libs/Consts';
import { openUrl } from '@/libs/Utils';
import FeedbackEmail from '@/components/FeedbackEmail.vue';
import SupportUs from '@/components/SupportUs.vue';
import SyncSettingsDialog from '@/components/SyncSettingsDialog.vue';
import { developerText } from '@/eastereggs';

const emit = defineEmits<{
    (e: 'setTitle', title: string): void;
}>();
onActivated(() => emit('setTitle', 'settings'));

const { $t } = useFluent();
const store = useSettingsStore();
const microsoftAuthStore = useMicrosoftAuthStore();
const colorMode = useColorMode().store;
const syncDialogVisible = ref(false);

microsoftAuthStore.init();

const microsoftAuthErrorText = computed(() => {
    const err = microsoftAuthStore.error;
    if (!err) return '';
    const keys: Record<string, string> = {
        'not-configured': 'ms-error-not-configured',
        'unsupported-platform': 'ms-error-unsupported',
        cancelled: 'ms-error-cancelled',
        'invalid-state': 'ms-error-invalid-state',
        'missing-code': 'ms-error-missing-code',
        network: 'ms-error-network',
        'token-exchange': 'ms-error-token-exchange',
        'invalid-token': 'ms-error-invalid-token',
        'session-expired': 'ms-error-session-expired',
        unknown: 'ms-error-unknown',
    };
    const base = $t(keys[err.code] ?? 'ms-error-unknown');
    return err.detail ? `${base} (${err.detail})` : base;
});

const appName = ref('BestCraft');
const version = ref('');
const tauriVersion = ref('');
var checkingUpdate = ref(false);
var onCheckUpdateClick = async () => {};
const licenseDialogVisible = ref(false);
const switchLinesDialogVisible = ref(false);

const MIN_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 200;
const DEFAULT_PAGE_SIZE = 100;

if (isTauri) {
    import('@tauri-apps/api/app').then(
        ({ getName, getVersion, getTauriVersion }) => {
            getName().then(n => (appName.value = n));
            getVersion().then(v => (version.value = v));
            getTauriVersion().then(t => (tauriVersion.value = t));
        },
    );
    onCheckUpdateClick = async () => {
        let { checkUpdate } = await import('../update');
        checkingUpdate.value = true;
        await checkUpdate($t, false);
        checkingUpdate.value = false;
    };
}

/// Fix language setting when datasource changed
function fixDataSourceLanguage() {
    const dsLangAllowedList = dataSourceList.get(store.dataSource);
    const dsLang = store.dataSourceLang;
    if (
        dsLangAllowedList &&
        dsLangAllowedList.length > 0 &&
        dsLangAllowedList.find(v => v == dsLang) == undefined
    ) {
        store.dataSourceLang = dsLangAllowedList[0];
    }
}

// read & write recipeTablePageSize from store
const recipeTablePageSize = computed({
    get: () => store.recipeTablePageSize,
    set: value => store.setRecipeTablePageSize(value),
});
</script>

<template>
    <el-scrollbar>
        <el-form class="setting-page" label-width="120px">
            <el-form-item :label="$t('language')">
                <el-select v-model="store.language">
                    <el-option :label="$t('system-lang')" value="system" />
                    <el-option
                        v-for="[v, name] in languages"
                        :label="name"
                        :value="v"
                    />
                </el-select>
            </el-form-item>
            <el-form-item :label="$t('theme')">
                <el-radio-group v-model="colorMode">
                    <el-radio-button value="light">
                        {{ $t('light') }}
                    </el-radio-button>
                    <el-radio-button value="dark">
                        {{ $t('dark') }}
                    </el-radio-button>
                    <el-radio-button value="auto">
                        {{ $t('auto') }}
                    </el-radio-button>
                </el-radio-group>
            </el-form-item>
            <el-form-item
                v-if="microsoftAuthStore.isSupported"
                :label="$t('ms-account')"
            >
                <div class="ms-auth">
                    <div
                        v-if="microsoftAuthStore.isLoggedIn"
                        class="ms-auth-account"
                    >
                        <el-tag type="success" round>
                            {{ $t('ms-logged-in') }}
                        </el-tag>
                        <span class="ms-auth-name">
                            {{ microsoftAuthStore.displayName }}
                        </span>
                        <el-text
                            v-if="
                                microsoftAuthStore.account?.username &&
                                microsoftAuthStore.account.username !==
                                    microsoftAuthStore.displayName
                            "
                            size="small"
                            type="info"
                        >
                            {{ microsoftAuthStore.account.username }}
                        </el-text>
                    </div>
                    <div
                        v-if="microsoftAuthStore.isLoggedIn"
                        class="ms-auth-actions"
                    >
                        <el-button @click="microsoftAuthStore.logout()">
                            {{ $t('ms-logout') }}
                        </el-button>
                        <el-button @click="syncDialogVisible = true">
                            {{ $t('ms-sync-settings') }}
                        </el-button>
                    </div>
                    <template v-else>
                        <el-text
                            v-if="!microsoftAuthStore.isConfigured"
                            type="warning"
                        >
                            {{ $t('ms-not-configured') }}
                        </el-text>
                        <template v-else>
                            <div class="ms-auth-actions">
                                <el-button
                                    type="primary"
                                    :loading="microsoftAuthStore.loading"
                                    :disabled="!microsoftAuthStore.initialized"
                                    @click="microsoftAuthStore.login()"
                                >
                                    {{ $t('ms-login') }}
                                </el-button>
                                <el-button
                                    v-if="microsoftAuthStore.loading"
                                    text
                                    @click="microsoftAuthStore.cancelLogin()"
                                >
                                    {{ $t('ms-cancel') }}
                                </el-button>
                            </div>
                            <el-text
                                v-if="!microsoftAuthStore.initialized"
                                size="small"
                                type="info"
                            >
                                {{ $t('ms-loading') }}
                            </el-text>
                            <el-text
                                v-else-if="microsoftAuthStore.loading"
                                size="small"
                                type="info"
                            >
                                {{ $t('ms-login-in-browser') }}
                            </el-text>
                        </template>
                    </template>
                    <el-text
                        v-if="!microsoftAuthStore.loading"
                        size="small"
                        type="info"
                    >
                        {{ $t('ms-privacy-note') }}
                    </el-text>
                    <el-alert
                        v-if="microsoftAuthStore.error"
                        :title="microsoftAuthErrorText"
                        type="error"
                        :closable="false"
                        show-icon
                    />
                </div>
            </el-form-item>
            <el-form-item :label="$t('data-source')">
                <el-select
                    v-model="store.dataSource"
                    @change="fixDataSourceLanguage"
                >
                    <el-option
                        v-for="dataSource in dataSourceList"
                        :label="$t(`ds-${dataSource[0].replace('.', '')}`)"
                        :value="dataSource[0]"
                    >
                        <span style="float: left">
                            {{ $t(`ds-${dataSource[0].replace('.', '')}`) }}
                        </span>
                        <span class="data-source-option-note">
                            {{
                                $t(`ds-${dataSource[0].replace('.', '')}-desc`)
                            }}
                        </span>
                    </el-option>
                </el-select>
            </el-form-item>
            <!-- Data source languages -->
            <el-form-item
                v-if="(dataSourceList.get(store.dataSource)?.length ?? 0) > 1"
            >
                <el-select v-model="store.dataSourceLang">
                    <el-option
                        v-for="lang in dataSourceList.get(store.dataSource)"
                        :label="$t(`dslang-${lang}`)"
                        :value="lang!"
                    >
                        <span style="float: left">
                            {{ $t(`dslang-${lang}`) }}
                        </span>
                    </el-option>
                </el-select>
            </el-form-item>
            <el-form-item :label="$t('page-size')">
                <el-input-number
                    v-model="recipeTablePageSize"
                    :min="MIN_PAGE_SIZE"
                    :max="MAX_PAGE_SIZE"
                    :step="10"
                    :precision="0"
                    controls-position="right"
                >
                    <template #suffix>
                        <span>{{ $t('rows-per-page') }}</span>
                    </template>
                </el-input-number>
            </el-form-item>
            <el-form-item v-if="isWebsite" :label="$t('switch-lines')">
                <el-button @click="switchLinesDialogVisible = true">
                    {{ $t('detail') }}
                </el-button>
                <el-dialog
                    v-model="switchLinesDialogVisible"
                    :title="$t('switch-lines')"
                >
                    <p>
                        BestCraft
                        是开源软件，可以在多个不同的服务器上部署，以下是目前已知的部署了本软件的网站：
                    </p>
                    <p>
                        <el-link href="https://tnze.yyyy.games/" type="primary">
                            YYYY.GAMES
                        </el-link>
                        <el-text size="small" type="info">
                            由 <span>瑤瑤瑤影@神意之地</span> 运营
                        </el-text>
                    </p>
                    <p>
                        <el-link
                            href="https://bestcraft.nbb.fan/"
                            type="primary"
                        >
                            NBB.FAN
                        </el-link>
                        <el-text size="small" type="info">
                            由 <span>N.B.B</span> 运营
                        </el-text>
                    </p>
                    <p>
                        <el-link
                            href="https://ffxiv-best-craft.pages.dev/"
                            type="primary"
                        >
                            Cloudflare Pages
                        </el-link>
                        <el-text size="small" type="info">
                            由 <span>Tnze</span> 随意地设置在 Cloudflare
                            上，不适合国内访问
                        </el-text>
                    </p>
                </el-dialog>
            </el-form-item>
            <template v-if="isTauri">
                <el-form-item :label="$t('version-number')">
                    {{ version }}
                </el-form-item>
                <el-form-item :label="$t('tauri')">
                    {{ tauriVersion }}
                </el-form-item>
                <el-form-item>
                    <el-button
                        type="primary"
                        @click="onCheckUpdateClick"
                        :loading="checkingUpdate"
                    >
                        {{
                            checkingUpdate
                                ? $t('checking-update')
                                : $t('check-update')
                        }}
                    </el-button>
                </el-form-item>
            </template>
            <el-form-item :label="$t('developer')">
                {{ developerText }}
            </el-form-item>
            <el-form-item :label="$t('feedback')">
                <FeedbackEmail @click="openUrl" :version="version" />
                <el-link @click="openUrl('https://qm.qq.com/q/YMujBifn6G')">
                    QQ群聊
                </el-link>
            </el-form-item>
            <el-form-item :label="$t('source')">
                <el-link
                    @click="openUrl('https://gitee.com/Tnze/ffxiv-best-craft')"
                >
                    Gitee
                </el-link>
                <el-link
                    @click="openUrl('https://github.com/Tnze/ffxiv-best-craft')"
                >
                    Github
                </el-link>
            </el-form-item>
            <el-form-item :label="$t('license')">
                <el-button @click="licenseDialogVisible = true">AGPL</el-button>
                <el-dialog
                    class="licenses-dialog"
                    v-model="licenseDialogVisible"
                    :title="$t('license')"
                    width="50%"
                >
                    <p>{{ $t('licenses-notices-1') }}</p>
                    <p>{{ $t('licenses-notices-2') }}</p>
                    <p>{{ $t('licenses-notices-3') }}</p>
                </el-dialog>
            </el-form-item>
            <el-form-item v-if="isYYYYGames" :label="$t('donate')">
                <SupportUs />
            </el-form-item>
        </el-form>
    </el-scrollbar>
    <SyncSettingsDialog v-model="syncDialogVisible" />
</template>

<style scoped>
.setting-page {
    margin-top: 20px;
    background-color: transparent !important;
}

.el-link {
    margin-right: 8px;
}

.el-select {
    width: 210px;
}

.data-source-option-note {
    float: right;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}

.ms-auth {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    max-width: 520px;
}

.ms-auth-account,
.ms-auth-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}

.ms-auth-name {
    font-weight: 500;
}
</style>

<fluent locale="zh-CN">
# language =
theme = 主题
light = 亮
dark = 暗
auto = 自动

page-size = 配方页大小
rows-per-page = 行/页

data-source = 数据源
ds-local = 本地
# ds-yyyygames =
ds-xivapi = Xivapi
ds-cafe-xivapi = 咖啡 Xivapi
ds-local-desc = 简中数据
ds-yyyygames-desc = 混合
ds-xivapi-desc = 多语言
ds-cafe-xivapi-desc = 多语言
switch-lines = 切换线路
dslang-zh-CN = 简体中文
dslang-zh-TW = 繁体中文
dslang-en = 英语
dslang-ja = 日语
dslang-de = 德语
dslang-fr = 法语
dslang-ko = 韩语
system-lang = 跟随系统
version-number = 版本号
tauri = Tauri
developer = 作者
feedback = 反馈 / 聊天
license = 许可
source = 源代码
donate = 捐赠
detail = 详情

ms-account = Microsoft 账号
ms-login = 登录 Microsoft 账号
ms-logout = 退出登录
ms-sync-settings = 云同步
ms-logged-in = 已登录
ms-not-configured = 未配置 Microsoft 登录（缺少 VITE_MS_CLIENT_ID）
ms-loading = 正在初始化登录状态…
ms-login-in-browser = 请在浏览器中完成 Microsoft 登录，完成后会自动返回客户端；之后可关闭浏览器页面。
ms-cancel = 取消
ms-privacy-note = 登录信息保存在本机；同步时仅通过 Microsoft Graph 读写你 OneDrive 中的应用专属目录。
ms-error-not-configured = 未配置 Microsoft 登录。
ms-error-unsupported = 当前平台不支持 Microsoft 登录。
ms-error-cancelled = 登录已取消或失败。
ms-error-invalid-state = 登录状态校验失败，请重试。
ms-error-missing-code = 未收到登录授权码。
ms-error-network = 网络请求失败。
ms-error-token-exchange = 登录凭证交换失败。
ms-error-invalid-token = 登录返回的账号信息无效。
ms-error-session-expired = 登录已过期，请重新登录。
ms-error-unknown = 登录失败。

check-update = 检查更新
checking-update = 正在检查更新
</fluent>

<fluent locale="zh-TW">
# language =
theme = 主題
light = 亮
dark = 暗
auto = 自動

page-size = 每頁配方數
rows-per-page = 行/頁

data-source = 資料來源
ds-local = 本地
# ds-yyyygames =
ds-xivapi = Xivapi
ds-cafe-xivapi = Cafe Xivapi
ds-local-desc = 國服資料
ds-yyyygames-desc = 混合
ds-xivapi-desc = 多语言
ds-cafe-xivapi-desc = 多语言
switch-lines = 切換線路
dslang-zh-CN = 簡體中文
dslang-zh-TW = 繁體中文
dslang-en = 英語
dslang-ja = 日語
dslang-de = 德語
dslang-fr = 法語
system-lang = 跟隨系統
version-number = 版本號
tauri = Tauri
developer = 作者
feedback = 反饋 / 聊天
license = 許可
source = 原始碼
donate = 捐贈
detail = 詳情

ms-account = Microsoft 帳號
ms-login = 登入 Microsoft 帳號
ms-logout = 登出
ms-sync-settings = 雲端同步
ms-logged-in = 已登入
ms-not-configured = 未設定 Microsoft 登入（缺少 VITE_MS_CLIENT_ID）
ms-loading = 正在初始化登入狀態…
ms-login-in-browser = 請在瀏覽器中完成 Microsoft 登入，完成後會自動返回用戶端；之後可關閉瀏覽器頁面。
ms-cancel = 取消
ms-privacy-note = 登入資訊保存在本機；同步時僅透過 Microsoft Graph 讀寫你 OneDrive 中的應用專屬目錄。
ms-error-not-configured = 未設定 Microsoft 登入。
ms-error-unsupported = 目前平台不支援 Microsoft 登入。
ms-error-cancelled = 登入已取消或失敗。
ms-error-invalid-state = 登入狀態驗證失敗，請重試。
ms-error-missing-code = 未收到登入授權碼。
ms-error-network = 網路請求失敗。
ms-error-token-exchange = 登入憑證交換失敗。
ms-error-invalid-token = 登入回傳的帳號資訊無效。
ms-error-session-expired = 登入已過期，請重新登入。
ms-error-unknown = 登入失敗。

check-update = 檢查更新
checking-update = 正在檢查更新
</fluent>

<fluent locale="en-US">
language = Language
theme = Theme
light = Light
dark = Dark
auto = Auto

page-size = Recipe page size
rows-per-page = rows/page

data-source = Data Source
ds-local = Local
ds-yyyygames = YYYY.GAMES
ds-xivapi = Xivapi
ds-cafe-xivapi = Cafe Xivapi
ds-local-desc = Chinese
ds-yyyygames-desc = Latest
ds-xivapi-desc = Latest
ds-cafe-xivapi-desc = Latest
switch-lines = Switch Lines
dslang-zh-CN = Simplified Chinese
dslang-zh-TW = Traditional Chinese
dslang-en = English
dslang-ja = Japanese
dslang-de = German
dslang-fr = French
system-lang = System
version-number = Version
tauri = Tauri
developer = Author
feedback = Feedback
license = License
source = Source
donate = Donate
detail = Detail

ms-account = Microsoft Account
ms-login = Sign in with Microsoft
ms-logout = Sign out
ms-sync-settings = Cloud Sync
ms-logged-in = Signed in
ms-not-configured = Microsoft sign-in is not configured (missing VITE_MS_CLIENT_ID)
ms-loading = Initializing sign-in status…
ms-login-in-browser = Complete Microsoft sign-in in your browser. You will be returned to the app automatically; you can close the browser tab afterwards.
ms-cancel = Cancel
ms-privacy-note = Sign-in information is stored locally. Sync only reads and writes the app-specific folder in your OneDrive via Microsoft Graph.
ms-error-not-configured = Microsoft sign-in is not configured.
ms-error-unsupported = Microsoft sign-in is not supported on this platform.
ms-error-cancelled = Sign-in was cancelled or failed.
ms-error-invalid-state = Sign-in state validation failed. Please try again.
ms-error-missing-code = No authorization code was received.
ms-error-network = Network request failed.
ms-error-token-exchange = Failed to exchange sign-in credentials.
ms-error-invalid-token = The account information returned by sign-in is invalid.
ms-error-session-expired = Sign-in has expired. Please sign in again.
ms-error-unknown = Sign-in failed.

check-update = Check Update
checking-update = Checking Update
</fluent>

<fluent locale="ja-JP">
# language =
data-source = データソース
ds-local = ローカル
# ds-xivapi =
# ds-cafe =

page-size = レシピページサイズ
rows-per-page = 行/ページ

switch-lines = サーバの切り替え
dslang-zh-CN = 簡体字中国語
dslang-zh-TW = 繁体字中国語
dslang-en = 英語
dslang-ja = 日本語
dslang-de = ドイツ語
dslang-fr = フランス語
version-number = バージョン
tauri = Tauri
developer = 作者
feedback = フィードバック
license = ライセンス
source = ソースコード
donate = 寄付する
detail = 詳細

ms-account = Microsoft アカウント
ms-login = Microsoft アカウントでログイン
ms-logout = ログアウト
ms-sync-settings = クラウド同期
ms-logged-in = ログイン済み
ms-not-configured = Microsoft ログインが設定されていません（VITE_MS_CLIENT_ID が不足）
ms-loading = ログイン状態を初期化しています…
ms-login-in-browser = ブラウザで Microsoft ログインを完了してください。完了後、自動的にアプリに戻ります。その後、ブラウザのタブは閉じてかまいません。
ms-cancel = キャンセル
ms-privacy-note = ログイン情報はこの端末に保存されます。同期は Microsoft Graph を通じて OneDrive のアプリ専用フォルダのみを読み書きします。
ms-error-not-configured = Microsoft ログインが設定されていません。
ms-error-unsupported = このプラットフォームでは Microsoft ログインを利用できません。
ms-error-cancelled = ログインがキャンセルされたか失敗しました。
ms-error-invalid-state = ログイン状態の検証に失敗しました。もう一度お試しください。
ms-error-missing-code = 認証コードを受信できませんでした。
ms-error-network = ネットワークリクエストに失敗しました。
ms-error-token-exchange = ログイン情報の交換に失敗しました。
ms-error-invalid-token = ログインで返されたアカウント情報が無効です。
ms-error-session-expired = ログインの有効期限が切れました。再度ログインしてください。
ms-error-unknown = ログインに失敗しました。

check-update = 更新のチェック
checking-update = 更新をチェックしています
</fluent>
