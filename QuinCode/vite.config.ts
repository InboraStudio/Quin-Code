import { defineConfig } from 'vite';
import electron from 'vite-plugin-electron';
import renderer from 'vite-plugin-electron-renderer';
import monacoEditorPlugin from 'vite-plugin-monaco-editor';
import { resolve } from 'path';

// Handle the default export from the monaco plugin
const monacoPlugin = (monacoEditorPlugin as any).default || monacoEditorPlugin;

export default defineConfig({
    plugins: [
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
                            external: ['electron']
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
                        outDir: 'dist-electron'
                    }
                }
            }
        ]),
        renderer(),
        monacoPlugin({
            languageWorkers: ['editorWorkerService', 'typescript', 'json', 'css', 'html']
        })
    ],
    resolve: {
        alias: {
            '@': resolve(__dirname, 'src')
        }
    },
    build: {
        rollupOptions: {
            input: {
                main: resolve(__dirname, 'index.html')
            }
        }
    }
});
