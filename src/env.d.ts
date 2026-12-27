/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_BESTCRAFT_TARGET: string;
    readonly VITE_MS_CLIENT_ID?: string;
    readonly VITE_MS_WEB_REDIRECT_URI?: string;
}

declare module '*.vue' {
    import type { DefineComponent } from 'vue';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/ban-types
    const component: DefineComponent<{}, {}, any>;
    export default component;
}

declare module '*.ftl' {
    import type { FluentResource } from '@fluent/bundle';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/ban-types
    const component: FluentResource;
    export default component;
}
