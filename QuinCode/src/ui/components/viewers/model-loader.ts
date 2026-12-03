/**
 * Loads 3D models from disk through the bridge.
 *
 * External resources (textures, .bin buffers, .mtl files) are pre-read into blob URLs before
 * parsing, and a LoadingManager URL modifier maps whatever relative/absolute URL a loader asks
 * for onto those blobs (exact relative path first, then by file name). Everything created here
 * is released by `dispose()`.
 */
import * as THREE from 'three';
import { api } from '@/ui/lib/api';
import { mimeFor } from '@/ui/lib/use-file-url';
import { basename, dirname, extname, join } from '@/ui/lib/paths';

export interface LoadedModel {
    object: THREE.Object3D;
    animations: THREE.AnimationClip[];
    /** Resource names a loader asked for but that could not be found. */
    missing: string[];
    /** Releases blob URLs (scene resources are disposed by the scene). */
    dispose(): void;
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tga', 'ktx2', 'dds', 'avif']);
const TRANSPARENT_PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const MAX_PREFETCH_BYTES = 256 * 1024 * 1024;
const MAX_DIR_IMAGES = 96;

function normKey(p: string): string {
    return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/{2,}/g, '/').toLowerCase();
}

function safeDecode(s: string): string {
    try {
        return decodeURIComponent(s);
    } catch {
        return s;
    }
}

class ResourceResolver {
    private byRel = new Map<string, string>();
    private byName = new Map<string, string>();
    private urls: string[] = [];
    private bytesRead = 0;
    readonly missing = new Set<string>();

    constructor(private dir: string) {}

    /** Reads `relative` (relative to the model's folder, or absolute) and registers it. */
    async add(relative: string): Promise<Uint8Array | null> {
        const rel = safeDecode(relative.split(/[?#]/)[0]).replace(/^file:\/\/\/?/i, '');
        if (!rel || /^(data|blob|https?):/i.test(rel)) return null;
        const key = normKey(rel);
        if (this.byRel.has(key)) return null;
        const isAbs = /^([A-Za-z]:[\\/]|\/)/.test(rel);
        const candidates = isAbs ? [rel, join(this.dir, basename(rel))] : [join(this.dir, rel), join(this.dir, basename(rel))];
        for (const file of candidates) {
            try {
                if (this.bytesRead > MAX_PREFETCH_BYTES) return null;
                const bytes = await api.fs.readBinary(file);
                this.bytesRead += bytes.byteLength;
                this.register(rel, file, bytes);
                return bytes;
            } catch {
                /* try next */
            }
        }
        return null;
    }

    register(rel: string, file: string, bytes: Uint8Array) {
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeFor(file) }));
        this.urls.push(url);
        this.byRel.set(normKey(rel), url);
        const name = basename(file).toLowerCase();
        if (!this.byName.has(name)) this.byName.set(name, url);
    }

    /** Preloads image files in the model folder and common texture sub-folders (for formats with arbitrary texture paths). */
    async prefetchFolderImages(): Promise<void> {
        const dirs = [this.dir];
        try {
            const entries = await api.fs.readDir(this.dir);
            for (const e of entries) if (e.isDirectory && /^(textures?|materials?|maps|images?|tex)$/i.test(e.name)) dirs.push(e.path);
        } catch {
            return;
        }
        let count = 0;
        for (const d of dirs) {
            let entries;
            try {
                entries = await api.fs.readDir(d);
            } catch {
                continue;
            }
            for (const e of entries) {
                if (e.isDirectory || !IMAGE_EXT.has(extname(e.name))) continue;
                if (++count > MAX_DIR_IMAGES) return;
                const rel = d === this.dir ? e.name : `${basename(d)}/${e.name}`;
                await this.add(rel);
            }
        }
    }

    resolve = (url: string): string => {
        if (/^(data|blob):/i.test(url)) return url;
        const clean = safeDecode(url.split(/[?#]/)[0]).replace(/^file:\/\/\/?/i, '');
        const hit = this.byRel.get(normKey(clean)) ?? this.byName.get(basename(clean).toLowerCase());
        if (hit) return hit;
        if (/^https?:/i.test(url)) return url;
        this.missing.add(basename(clean));
        return IMAGE_EXT.has(extname(clean)) ? TRANSPARENT_PX : url;
    };

    dispose() {
        for (const u of this.urls) URL.revokeObjectURL(u);
        this.urls = [];
        this.byRel.clear();
        this.byName.clear();
    }
}

function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
    return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? (bytes.buffer as ArrayBuffer) : (bytes.slice().buffer as ArrayBuffer);
}

function glbJson(bytes: Uint8Array): { buffers?: { uri?: string }[]; images?: { uri?: string }[] } | null {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) return null;
    const len = dv.getUint32(12, true);
    if (dv.getUint32(16, true) !== 0x4e4f534a) return null;
    try {
        return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len)));
    } catch {
        return null;
    }
}

function mtlTextures(text: string): string[] {
    const out: string[] = [];
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!/^(map_\w+|bump|disp|decal|refl|norm)\s/i.test(line)) continue;
        // Options (-s 1 1 1, -bm 0.5, …) precede the file name; take the trailing token(s).
        const parts = line.split(/\s+/).slice(1);
        let i = 0;
        while (i < parts.length && parts[i].startsWith('-')) {
            const opt = parts[i].toLowerCase();
            const argc = opt === '-s' || opt === '-o' || opt === '-t' ? 3 : opt === '-mm' ? 2 : 1;
            i += 1 + argc;
        }
        const file = parts.slice(i).join(' ');
        if (file) out.push(file);
    }
    return out;
}

function standardMaterial(geometry: THREE.BufferGeometry): THREE.Material {
    return new THREE.MeshStandardMaterial({ color: geometry.hasAttribute('color') ? 0xffffff : 0xb8bcc8, vertexColors: geometry.hasAttribute('color'), metalness: 0.05, roughness: 0.65, side: THREE.DoubleSide });
}

export async function loadModel(path: string): Promise<LoadedModel> {
    const ext = extname(path);
    const dir = dirname(path);
    const resolver = new ResourceResolver(dir);
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(resolver.resolve);
    const idle = trackManager(manager);

    try {
        const bytes = await api.fs.readBinary(path);
        if (ext === 'fbx' || ext === 'obj' || ext === 'dae') {
            const { TGALoader } = await import('three/examples/jsm/loaders/TGALoader.js');
            manager.addHandler(/\.tga$/i, new TGALoader(manager));
        }
        let object: THREE.Object3D;
        let animations: THREE.AnimationClip[] = [];

        switch (ext) {
            case 'gltf':
            case 'glb': {
                const json = ext === 'gltf' ? (JSON.parse(new TextDecoder().decode(bytes)) as ReturnType<typeof glbJson>) : glbJson(bytes);
                const uris = [...(json?.buffers ?? []), ...(json?.images ?? [])].map((b) => b.uri).filter((u): u is string => !!u && !u.startsWith('data:'));
                await Promise.all(uris.map((u) => resolver.add(u)));
                const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
                const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
                const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
                const gltf = await loader.parseAsync(ext === 'gltf' ? new TextDecoder().decode(bytes) : arrayBufferOf(bytes), '');
                object = gltf.scene ?? gltf.scenes?.[0];
                if (!object) throw new Error('The glTF file contains no scene.');
                animations = gltf.animations ?? [];
                break;
            }
            case 'obj': {
                const text = new TextDecoder().decode(bytes);
                const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
                const loader = new OBJLoader(manager);
                const libs = [...text.matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)].map((m) => m[1]);
                if (libs.length) {
                    const { MTLLoader } = await import('three/examples/jsm/loaders/MTLLoader.js');
                    for (const lib of libs) {
                        const mtlBytes = await resolver.add(lib);
                        if (!mtlBytes) {
                            resolver.missing.add(basename(lib));
                            continue;
                        }
                        const mtlText = new TextDecoder().decode(mtlBytes);
                        // Texture paths in the MTL are relative to the MTL's folder.
                        const mtlDir = dirname(lib.replace(/\\/g, '/'));
                        await Promise.all(mtlTextures(mtlText).map((t) => resolver.add(mtlDir && mtlDir !== lib ? `${mtlDir}/${t}` : t).then((r) => r ?? resolver.add(t))));
                        const creator = new MTLLoader(manager).parse(mtlText, mtlDir && mtlDir !== lib ? `${mtlDir}/` : '');
                        creator.preload();
                        loader.setMaterials(creator);
                    }
                }
                object = loader.parse(text);
                break;
            }
            case 'fbx': {
                await resolver.prefetchFolderImages();
                const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
                const group = new FBXLoader(manager).parse(arrayBufferOf(bytes), '');
                object = group;
                animations = group.animations ?? [];
                break;
            }
            case 'dae': {
                await resolver.prefetchFolderImages();
                const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js');
                const result = new ColladaLoader(manager).parse(new TextDecoder().decode(bytes), '');
                if (!result?.scene) throw new Error('The Collada file could not be parsed.');
                object = result.scene;
                animations = result.scene.animations ?? [];
                break;
            }
            case 'stl': {
                const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
                const geometry = new STLLoader().parse(arrayBufferOf(bytes));
                if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
                object = new THREE.Mesh(geometry, standardMaterial(geometry));
                object.rotation.x = -Math.PI / 2; // STL is Z-up by convention.
                break;
            }
            case 'ply': {
                const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js');
                const geometry = new PLYLoader().parse(arrayBufferOf(bytes));
                if (geometry.index) {
                    if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
                    object = new THREE.Mesh(geometry, standardMaterial(geometry));
                } else {
                    const hasColor = geometry.hasAttribute('color');
                    object = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.01, vertexColors: hasColor, color: hasColor ? 0xffffff : 0xb8bcc8, sizeAttenuation: true }));
                }
                break;
            }
            default:
                throw new Error(`Unsupported model format: .${ext}`);
        }

        // Wait for textures requested during parsing so the first frame is complete (bounded wait).
        await idle(15000);

        return {
            object,
            animations,
            missing: [...resolver.missing],
            dispose: () => resolver.dispose(),
        };
    } catch (err) {
        resolver.dispose();
        throw err;
    }
}

/** Tracks in-flight loads on a manager; the returned function resolves once it is idle (or after a timeout). */
function trackManager(manager: THREE.LoadingManager): (timeoutMs: number) => Promise<void> {
    let busy = false;
    let waiters: (() => void)[] = [];
    manager.onStart = () => {
        busy = true;
    };
    manager.onLoad = () => {
        busy = false;
        const w = waiters;
        waiters = [];
        w.forEach((fn) => fn());
    };
    return (timeoutMs) =>
        new Promise<void>((resolve) => {
            if (!busy) return resolve();
            const timer = setTimeout(resolve, timeoutMs);
            waiters.push(() => {
                clearTimeout(timer);
                resolve();
            });
        });
}

/** Disposes every geometry, material and texture under `root`. */
export function disposeObject(root: THREE.Object3D): void {
    const textures = new Set<THREE.Texture>();
    const materials = new Set<THREE.Material>();
    root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (mat) for (const m of Array.isArray(mat) ? mat : [mat]) materials.add(m);
        const skinned = obj as THREE.SkinnedMesh;
        if (skinned.isSkinnedMesh) skinned.skeleton?.dispose();
    });
    for (const m of materials) {
        for (const value of Object.values(m)) {
            if (value instanceof THREE.Texture) textures.add(value);
        }
        m.dispose();
    }
    for (const t of textures) {
        const image = t.image as { close?: () => void } | undefined;
        if (image && typeof image.close === 'function') image.close(); // ImageBitmap
        t.dispose();
    }
}
