import { Component, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/ui/components/ui/button';

/** Keeps one broken view from taking down the whole window. */
export class ErrorBoundary extends Component<{ children: ReactNode; label?: string; resetKey?: unknown }, { error: Error | null }> {
    state = { error: null as Error | null };
    static getDerivedStateFromError(error: Error) {
        return { error };
    }
    componentDidCatch(error: Error) {
        console.error(`[${this.props.label ?? 'view'}]`, error);
    }
    componentDidUpdate(prev: { resetKey?: unknown }) {
        if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
    }
    render() {
        if (!this.state.error) return this.props.children;
        return (
            <div className="grid h-full place-items-center p-6">
                <div className="flex max-w-md flex-col items-center gap-3 text-center">
                    <AlertTriangle className="size-6 text-warning" />
                    <div className="text-[13px] font-medium">{this.props.label ?? 'This view'} crashed</div>
                    <pre className="max-h-40 w-full overflow-auto rounded-md bg-muted p-2 text-left text-[11px] text-muted-foreground">{this.state.error.message}</pre>
                    <Button size="sm" variant="secondary" onClick={() => this.setState({ error: null })}><RotateCcw className="size-3.5" />Try again</Button>
                </div>
            </div>
        );
    }
}
