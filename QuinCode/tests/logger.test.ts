// Logger Tests
import { describe, it, expect, beforeEach } from 'vitest';
import { logger, LogLevel } from '../src/utils/logger';

describe('logger', () => {
    beforeEach(() => {
        logger.clearLogs();
        logger.setLevel(LogLevel.DEBUG);
    });

    describe('log levels', () => {
        it('should set and get log level', () => {
            logger.setLevel(LogLevel.WARN);
            expect(logger.getLevel()).toBe(LogLevel.WARN);
        });
    });

    describe('logging', () => {
        it('should log debug messages', () => {
            logger.debug('TestModule', 'Debug message');
            const logs = logger.getLogs();
            expect(logs.length).toBe(1);
            expect(logs[0].level).toBe('DEBUG');
            expect(logs[0].module).toBe('TestModule');
            expect(logs[0].message).toBe('Debug message');
        });

        it('should log info messages', () => {
            logger.info('TestModule', 'Info message');
            const logs = logger.getLogs();
            expect(logs[0].level).toBe('INFO');
        });

        it('should log warn messages', () => {
            logger.warn('TestModule', 'Warning message');
            const logs = logger.getLogs();
            expect(logs[0].level).toBe('WARN');
        });

        it('should log error messages', () => {
            logger.error('TestModule', 'Error message');
            const logs = logger.getLogs();
            expect(logs[0].level).toBe('ERROR');
        });
    });

    describe('level filtering', () => {
        it('should filter out debug messages when level is INFO', () => {
            logger.setLevel(LogLevel.INFO);
            logger.debug('TestModule', 'Debug message');
            logger.info('TestModule', 'Info message');
            const logs = logger.getLogs();
            expect(logs.length).toBe(1);
            expect(logs[0].level).toBe('INFO');
        });
    });

    describe('log management', () => {
        it('should return limited number of logs', () => {
            logger.info('Module', 'Message 1');
            logger.info('Module', 'Message 2');
            logger.info('Module', 'Message 3');
            const logs = logger.getLogs(2);
            expect(logs.length).toBe(2);
        });

        it('should clear logs', () => {
            logger.info('Module', 'Message');
            logger.clearLogs();
            expect(logger.getLogs().length).toBe(0);
        });
    });
});
