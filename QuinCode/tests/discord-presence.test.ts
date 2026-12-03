import { describe, expect, it } from 'vitest';
import { buildPresence, presenceArt } from '../src/ui/lib/discord-presence';
import type { Tab } from '../src/ui/store/editor';

const tab = (title: string, kind: Tab['kind']): Tab => ({ id: '1', key: `/p/${title}`, path: `/p/${title}`, kind, title, preview: false, pinned: false });

describe('discord presence', () => {
    it('uses art uploaded to the Discord app when there is some', () => {
        expect(presenceArt('text', 'main.cpp')).toEqual({ key: 'cpp', label: 'C++' });
        expect(presenceArt('text', 'package.json').key).toBe('node_js');
        expect(presenceArt('shader', 'water.glsl').key).toBe('shader');
    });

    it('gives headers and other languages a hosted icon instead of the fallback', () => {
        const h = presenceArt('text', 'player.h');
        expect(h.label).toBe('C/C++ Header');
        expect(h.key).toMatch(/^https:\/\/images\.weserv\.nl\/.*file_type_cheader\.svg/);
        expect(presenceArt('text', 'Player.cs').key).toContain('file_type_csharp.svg');
        for (const name of ['a.h', 'b.ts', 'c.rs', 'd.unknownext']) expect(presenceArt('text', name).key.length).toBeLessThanOrEqual(300);
    });

    it('describes viewers, not just code', () => {
        expect(buildPresence(tab('hero.png', 'image'), { showFile: true, workspace: 'Game', activity: 'Painting' })).toMatchObject({
            details: 'Editing image hero.png',
            state: 'Painting',
            largeImageText: 'Image',
            smallImageKey: 'quin_code',
        });
        const bin = buildPresence(tab('driver.sys', 'binary'), { showFile: true, workspace: null, activity: 'Pseudocode · DriverEntry' });
        expect(bin.details).toBe('Reverse engineering driver.sys');
        expect(bin.largeImageText).toBe('SYS binary');
    });

    it('hides the file name when asked', () => {
        const p = buildPresence(tab('secret.ts', 'text'), { showFile: false, workspace: 'Game', activity: null });
        expect(p.details).toBe('Editing a TypeScript file');
        expect(p.state).toBe('In Game');
    });
});
