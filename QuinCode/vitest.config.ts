import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        globals: true,
        environment: 'node',
        include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
        exclude: ['node_modules', 'dist', 'release'],
        coverage: {
            reporter: ['text', 'html'],
            exclude: ['node_modules/', 'tests/']
        }
    }
});
