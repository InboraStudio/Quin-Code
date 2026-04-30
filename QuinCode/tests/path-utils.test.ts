// Path Utils Tests
import { describe, it, expect } from 'vitest';
import {
    getFileName,
    getFileExtension,
    getDirectory,
    hasExtension,
    isChildPath
} from '../src/utils/path-utils';

describe('path-utils', () => {
    describe('getFileName', () => {
        it('should extract filename from Unix path', () => {
            expect(getFileName('/home/user/file.txt')).toBe('file.txt');
        });

        it('should extract filename from Windows path', () => {
            expect(getFileName('C:\\Users\\User\\file.txt')).toBe('file.txt');
        });

        it('should return the input if no path separator', () => {
            expect(getFileName('file.txt')).toBe('file.txt');
        });
    });

    describe('getFileExtension', () => {
        it('should extract extension from filename', () => {
            expect(getFileExtension('file.txt')).toBe('txt');
        });

        it('should return lowercase extension', () => {
            expect(getFileExtension('file.TXT')).toBe('txt');
        });

        it('should handle multiple dots', () => {
            expect(getFileExtension('file.test.ts')).toBe('ts');
        });

        it('should return empty string for no extension', () => {
            expect(getFileExtension('Makefile')).toBe('');
        });
    });

    describe('getDirectory', () => {
        it('should extract directory from path', () => {
            expect(getDirectory('/home/user/file.txt')).toBe('/home/user');
        });

        it('should handle Windows paths', () => {
            expect(getDirectory('C:\\Users\\User\\file.txt')).toBe('C:/Users/User');
        });
    });

    describe('hasExtension', () => {
        it('should return true for matching extension', () => {
            expect(hasExtension('file.ts', 'ts', 'js')).toBe(true);
        });

        it('should be case insensitive', () => {
            expect(hasExtension('file.TS', 'ts')).toBe(true);
        });

        it('should return false for non-matching extension', () => {
            expect(hasExtension('file.py', 'ts', 'js')).toBe(false);
        });
    });

    describe('isChildPath', () => {
        it('should return true for child path', () => {
            expect(isChildPath('/home/user', '/home/user/project/file.txt')).toBe(true);
        });

        it('should return false for non-child path', () => {
            expect(isChildPath('/home/user', '/home/admin/file.txt')).toBe(false);
        });

        it('should be case insensitive', () => {
            expect(isChildPath('C:\\Users', 'C:\\users\\file.txt')).toBe(true);
        });
    });
});
