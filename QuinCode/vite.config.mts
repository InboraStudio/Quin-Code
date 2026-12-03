import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import electron from 'vite-plugin-electron';
import monacoEditorPlugin from 'vite-plugin-monaco-editor';
import { resolve } from 'path';
import { copyFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

// Handle the default export from the monaco plugin
const monacoPlugin = (monacoEditorPlugin as any).default || monacoEditorPlugin;

// Plugin to copy asset folders to dist
function copyAssetsPlugin() {
    return {
        name: 'copy-assets',
        closeBundle() {
            // Editor background images (settings → Editor Background).
            const assetFolders = ['UwU Hehe'];
            const distDir = resolve(__dirname, 'dist');

            assetFolders.forEach(folder => {
                const src = resolve(__dirname, folder);
                const dest = join(distDir, folder);

                if (existsSync(src)) {
                    if (!existsSync(dest)) {
                        mkdirSync(dest, { recursive: true });
                    }

                    // Copy all files from source to destination
                    const copyRecursive = (srcDir: string, destDir: string) => {
                        const entries = readdirSync(srcDir);
                        entries.forEach(entry => {
                            const srcPath = join(srcDir, entry);
                            const destPath = join(destDir, entry);

                            if (statSync(srcPath).isDirectory()) {
                                if (!existsSync(destPath)) {
                                    mkdirSync(destPath, { recursive: true });
                                }
                                copyRecursive(srcPath, destPath);
                            } else {
                                copyFileSync(srcPath, destPath);
                            }
                        });
                    };

                    copyRecursive(src, dest);
                    console.log(`✓ Copied ${folder} to dist`);
                }
            });
        }
    };
}

export default defineConfig({
    plugins: [
        react(),
        tailwindcss(),
        electron([
            {
                entry: 'electron/main.ts',
                onstart(options) {
                    options.startup();
                },
                vite: {
                    build: {
                        outDir: 'dist-electron',
                        rollupOptions: {
                            external: ['electron', 'discord-rpc', 'node-pty', 'bufferutil', 'utf-8-validate', 'iced-x86']
                        }
                    }
                }
            },
            {
                entry: 'electron/preload.ts',
                onstart(options) {
                    options.reload();
                },
                vite: {
                    build: {
                        outDir: 'dist-electron',
                        rollupOptions: {
                            external: ['electron']
                        }
                    }
                }
            }
        ]),
        monacoPlugin({
            languageWorkers: ['editorWorkerService', 'typescript', 'json', 'css', 'html']
        }),
        copyAssetsPlugin()
    ],
    // Ensure public directory assets are copied to dist
    publicDir: 'public',
    resolve: {
        alias: {
            '@': resolve(__dirname, 'src')
        }
    },
    build: {
        // Copy public assets (including pdf.worker.min.js) to dist
        copyPublicDir: true,
        rollupOptions: {
            input: {
                main: resolve(__dirname, 'index.html')
            },
            output: {
                // Keep big, rarely-changing vendors in their own cacheable chunks.
                manualChunks(id) {
                    if (!id.includes('node_modules')) return;
                    if (id.includes('monaco-editor')) return 'monaco';
                    if (id.includes('@xterm')) return 'xterm';
                    if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) return 'react';
                }
            }
        },
        chunkSizeWarningLimit: 4000
    }
});
