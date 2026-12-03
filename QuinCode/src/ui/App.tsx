import { useEffect, useState } from 'react';
import { TooltipProvider } from '@/ui/components/ui/tooltip';
import { Toaster } from '@/ui/components/ui/sonner';
import { Workbench } from '@/ui/components/workbench/Workbench';
import { boot } from './boot';

export function App() {
    const [ready, setReady] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        boot().then(() => setReady(true)).catch((err) => {
            console.error(err);
            setError(err?.stack ?? String(err));
            setReady(true);
        });
    }, []);
    if (!ready) return <div className="grid h-full place-items-center bg-background text-xs text-muted-foreground">Starting QuinCode…</div>;
    return (
        <TooltipProvider delayDuration={400} skipDelayDuration={150}>
            <Workbench />
            <Toaster position="bottom-right" closeButton />
            {error && (
                <pre className="fixed bottom-8 left-4 right-4 z-[100] max-h-60 overflow-auto rounded-md border border-destructive bg-popover p-3 text-xs text-destructive">{error}</pre>
            )}
        </TooltipProvider>
    );
}
