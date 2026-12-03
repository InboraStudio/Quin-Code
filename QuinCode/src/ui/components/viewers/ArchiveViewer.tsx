import type { Tab } from '@/ui/store/editor';
import { ViewerMessage } from './shared';

/** Placeholder: replaced by the full archive browser. */
export default function ArchiveViewer({ tab }: { tab: Tab; visible: boolean }) {
    return <ViewerMessage title="Archive" detail={tab.path ?? tab.title} />;
}
