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

import { microsoftFetch } from './auth';

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

export type MicrosoftTokenProvider = (
    forceRefresh?: boolean,
) => Promise<string>;

export class MicrosoftGraphError extends Error {
    constructor(
        public readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = 'MicrosoftGraphError';
    }
}

export interface GraphDriveItem {
    eTag?: string;
    etag?: string;
    lastModifiedDateTime?: string;
}

export function getDriveItemETag(item: GraphDriveItem): string {
    const etag = item.eTag ?? item.etag;
    if (typeof etag !== 'string' || etag.length === 0) {
        throw new MicrosoftGraphError(0, 'Missing eTag on drive item');
    }
    return etag;
}

function itemUrl(fileName: string): string {
    return `${GRAPH_BASE}/me/drive/special/approot:/${encodeURIComponent(fileName)}`;
}

async function parseGraphError(
    response: Response,
): Promise<MicrosoftGraphError> {
    let message = `HTTP ${response.status}`;
    try {
        const body = (await response.json()) as {
            error?: { code?: string; message?: string };
        };
        if (body?.error?.message) {
            message = body.error.message;
        } else if (body?.error?.code) {
            message = body.error.code;
        }
    } catch {
        // Ignore invalid error body
    }
    return new MicrosoftGraphError(response.status, message);
}

async function graphFetch(
    url: string,
    init: RequestInit | undefined,
    getToken: MicrosoftTokenProvider,
): Promise<Response> {
    let forceRefresh = false;
    for (let attempt = 0; attempt < 2; attempt++) {
        const token = await getToken(forceRefresh);
        const headers = new Headers(init?.headers);
        headers.set('Authorization', `Bearer ${token}`);
        const response = await microsoftFetch(url, { ...init, headers });
        if (response.status === 401 && attempt === 0) {
            forceRefresh = true;
            continue;
        }
        if (response.status === 429 && attempt === 0) {
            const retryAfter = Number(response.headers.get('retry-after'));
            const waitSeconds =
                Number.isFinite(retryAfter) && retryAfter > 0
                    ? Math.min(retryAfter, 30)
                    : 1;
            await new Promise(resolve =>
                setTimeout(resolve, waitSeconds * 1000),
            );
            continue;
        }
        return response;
    }
    throw new MicrosoftGraphError(401, 'Unauthorized');
}

export async function getDriveItem(
    fileName: string,
    getToken: MicrosoftTokenProvider,
): Promise<GraphDriveItem | null> {
    const response = await graphFetch(
        itemUrl(fileName),
        { method: 'GET' },
        getToken,
    );
    if (response.status === 404) {
        return null;
    }
    if (!response.ok) {
        throw await parseGraphError(response);
    }
    return (await response.json()) as GraphDriveItem;
}

export async function downloadDriveItem(
    fileName: string,
    getToken: MicrosoftTokenProvider,
): Promise<string> {
    const response = await graphFetch(
        `${itemUrl(fileName)}:/content`,
        { method: 'GET' },
        getToken,
    );
    if (!response.ok) {
        throw await parseGraphError(response);
    }
    return await response.text();
}

export async function uploadDriveItem(
    fileName: string,
    content: string,
    getToken: MicrosoftTokenProvider,
    options: { ifMatch?: string; ifNoneMatch?: string } = {},
): Promise<GraphDriveItem> {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (options.ifMatch) headers.set('If-Match', options.ifMatch);
    if (options.ifNoneMatch) headers.set('If-None-Match', options.ifNoneMatch);

    const response = await graphFetch(
        `${itemUrl(fileName)}:/content`,
        { method: 'PUT', headers, body: content },
        getToken,
    );
    if (!response.ok) {
        throw await parseGraphError(response);
    }
    const text = await response.text();
    if (text) {
        try {
            return JSON.parse(text) as GraphDriveItem;
        } catch {
            // Fall through to metadata lookup
        }
    }
    const item = await getDriveItem(fileName, getToken);
    if (!item) {
        throw new MicrosoftGraphError(
            response.status,
            'Uploaded file metadata is unavailable',
        );
    }
    return item;
}
