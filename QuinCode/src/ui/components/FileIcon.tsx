import { memo } from 'react';
import {
    Archive, Binary, Box, Braces, Code2, File, FileAudio, FileText, FileVideo, GitBranch, Image, Lock, Package,
    Settings2, Sparkles, SquareTerminal, BookOpen,
} from 'lucide-react';
import { iconFor, IconSpec } from '@/ui/lib/file-types';
import { cn } from '@/ui/lib/utils';

const ICONS: Record<IconSpec['icon'], typeof File> = {
    code: Code2, braces: Braces, text: FileText, image: Image, model: Box, audio: FileAudio, video: FileVideo, archive: Archive,
    terminal: SquareTerminal, settings: Settings2, shader: Sparkles, binary: Binary, markdown: BookOpen, lock: Lock, git: GitBranch,
    package: Package, file: File,
};

export const FileIcon = memo(function FileIcon({ path, className }: { path: string; className?: string }) {
    const spec = iconFor(path);
    const Icon = ICONS[spec.icon];
    return <Icon className={cn('size-4 shrink-0', className)} style={{ color: spec.color }} strokeWidth={1.8} />;
});
