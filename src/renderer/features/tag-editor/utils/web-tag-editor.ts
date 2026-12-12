import type {
    ArtworkKind,
    BatchFileError,
    FileArtworkData,
    TagEditorUtils,
    TagValue,
} from '/@/shared/types/tag-editor';

import { PROPERTIES } from 'taglib-wasm';

import { bytesToBase64 } from './utils';

import { nasFetch } from '/@/renderer/features/web-search/nas-fetch';

// Feishin web (iPhone) : pas d'accès aux fichiers, l'API musique du NAS lit et écrit les tags
// des FLAC (routes /tags/*). Les champs y portent leur nom Vorbis (ALBUMARTIST) ; l'éditeur,
// comme taglib-wasm sur PC, utilise le nom PROPERTIES (albumArtist) des champs connus.
const PROPERTY_KEYS = PROPERTIES as Record<string, { key: string }>;
const FROM_FILE_KEY = new Map(Object.entries(PROPERTY_KEYS).map(([name, { key }]) => [key, name]));
const toFileKey = (key: string) => PROPERTY_KEYS[key]?.key ?? key.toUpperCase();

const post = async <T>(path: string, body: unknown): Promise<T> => {
    const res = await nasFetch(path, {
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
    });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? res.statusText);
    return res.json();
};

const sameValue = (a: TagValue | undefined, b: TagValue | undefined) =>
    JSON.stringify(a) === JSON.stringify(b);

const readSongMetadataBatch: TagEditorUtils['readSongMetadataBatch'] = async (filePaths) => {
    try {
        const {
            artwork,
            failedFiles,
            fileTags: raw,
        } = await post<{
            artwork: Record<string, FileArtworkData>;
            failedFiles: BatchFileError[];
            fileTags: Record<string, Record<string, string[]>>;
        }>('/tags/read', { paths: filePaths });

        const fileTags: Record<string, Record<string, TagValue>> = {};
        const multiValueKeys = new Set<string>();
        for (const [path, tags] of Object.entries(raw)) {
            fileTags[path] = {};
            for (const [fileKey, values] of Object.entries(tags)) {
                if (!values.length || values[0] === '') continue;
                const key = FROM_FILE_KEY.get(fileKey) ?? fileKey;
                fileTags[path][key] = values.length === 1 ? values[0] : values;
                if (values.length > 1) multiValueKeys.add(key);
            }
        }

        // Valeurs différentes d'un fichier à l'autre : null, affiché « (Valeurs multiples) »
        const read = filePaths.filter((path) => fileTags[path]);
        const tagSummary: Record<string, null | TagValue> = { ...fileTags[read[0]] };
        for (const path of read.slice(1)) {
            const keys = new Set([...Object.keys(fileTags[path]), ...Object.keys(tagSummary)]);
            for (const key of keys) {
                if (!sameValue(tagSummary[key] ?? undefined, fileTags[path][key])) {
                    tagSummary[key] = null;
                }
            }
        }

        // Comme sur PC : pochette commune si présente partout avec la même taille
        const covers = read.map((path) => artwork[path]);
        const first = covers[0];
        const artworkKind: ArtworkKind = covers.every((cover) => !cover)
            ? 'none'
            : covers.every((cover) => cover && cover.data.length === first?.data.length)
              ? 'common'
              : 'mixed';

        return {
            artworkKind,
            failedFiles,
            fileArtwork: artwork,
            fileTags,
            multiValueKeys: [...multiValueKeys],
            readCount: read.length,
            success: read.length > 0,
            tagSummary,
            totalCount: filePaths.length,
            ...(artworkKind === 'common' && first
                ? { artworkData: first.data, artworkMimeType: first.mimeType }
                : {}),
        };
    } catch (err) {
        return { artworkKind: 'none', error: String(err), success: false };
    }
};

const toValues = (key: string, value: TagValue): string[] => {
    // Paroles : un seul champ, comme setLyrics de taglib sur PC
    if (key === 'lyrics' && Array.isArray(value)) return [value.join('\n\n')];
    return Array.isArray(value) ? value : [value];
};

const writeSongTagsBatch: TagEditorUtils['writeSongTagsBatch'] = async (
    filePaths,
    edits,
    removed,
    artworkOp,
) => {
    try {
        return await post('/tags/write', {
            artwork:
                artworkOp?.type === 'set'
                    ? {
                          data: bytesToBase64(artworkOp.bytes),
                          mimeType: artworkOp.mimeType,
                          type: 'set',
                      }
                    : artworkOp,
            edits: Object.fromEntries(
                Object.entries(edits).map(([key, value]) => [toFileKey(key), toValues(key, value)]),
            ),
            paths: filePaths,
            removed: removed.map(toFileKey),
        });
    } catch (err) {
        return { error: String(err), success: false };
    }
};

/** Choix d'une image de pochette (remplace le sélecteur de fichiers natif du PC). */
export const pickWebImage = () =>
    new Promise<File | null>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/jpeg,image/png,image/gif,image/webp';
        input.onchange = () => resolve(input.files?.[0] ?? null);
        input.oncancel = () => resolve(null);
        input.click();
    });

export const webTagEditor: TagEditorUtils = {
    cancelReadSongMetadata: () => {},
    offBatchProgress: () => {},
    onBatchProgress: () => {},
    readLocalImage: async () => ({ success: false }),
    readSongMetadataBatch,
    writeSongTagsBatch,
};
