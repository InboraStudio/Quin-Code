/**
 * Live GLSL fragment shader preview (WebGL2, falling back to WebGL1).
 * Recompiles (debounced) as the Monaco model changes; compile errors are shown in an overlay
 * and as Monaco markers on the source. The last good program keeps running on error.
 */
import { useEffect, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { Badge } from '@/ui/components/ui/badge';
import { ToggleGroup, ToggleGroupItem } from '@/ui/components/ui/toggle-group';
import type { Tab } from '@/ui/store/editor';
import { parseShaderLog, wrapShader, type ShaderError, type ShaderStyle } from './shader-wrap';
import { Spinner, ToolButton, Toolbar, ToolSep, ToolSpacer, useDocText, ViewerMessage } from './shared';

type GL = WebGLRenderingContext | WebGL2RenderingContext;

interface Program {
    program: WebGLProgram;
    uniforms: Map<string, { loc: WebGLUniformLocation; type: number }>;
    attrib: number;
}

const MARKER_OWNER = 'shader';

function compile(gl: GL, type: number, src: string): { shader: WebGLShader | null; log: string } {
    const sh = gl.createShader(type);
    if (!sh) return { shader: null, log: 'Could not create shader.' };
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh) ?? 'Unknown compile error';
        gl.deleteShader(sh);
        return { shader: null, log };
    }
    return { shader: sh, log: '' };
}

function build(gl: GL, vertex: string, fragment: string): { program: Program | null; log: string; stage: 'vertex' | 'fragment' | 'link' | null } {
    const vs = compile(gl, gl.VERTEX_SHADER, vertex);
    if (!vs.shader) return { program: null, log: vs.log, stage: 'vertex' };
    const fs = compile(gl, gl.FRAGMENT_SHADER, fragment);
    if (!fs.shader) {
        gl.deleteShader(vs.shader);
        return { program: null, log: fs.log, stage: 'fragment' };
    }
    const p = gl.createProgram()!;
    gl.attachShader(p, vs.shader);
    gl.attachShader(p, fs.shader);
    gl.bindAttribLocation(p, 0, 'a_position');
    gl.linkProgram(p);
    gl.deleteShader(vs.shader);
    gl.deleteShader(fs.shader);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const log = gl.getProgramInfoLog(p) ?? 'Link failed';
        gl.deleteProgram(p);
        return { program: null, log, stage: 'link' };
    }
    const uniforms = new Map<string, { loc: WebGLUniformLocation; type: number }>();
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(p, i);
        if (!info) continue;
        const loc = gl.getUniformLocation(p, info.name);
        if (loc) uniforms.set(info.name.replace(/\[0\]$/, ''), { loc, type: info.type });
    }
    return { program: { program: p, uniforms, attrib: gl.getAttribLocation(p, 'a_position') }, log: '', stage: null };
}

/** Sets a uniform from up to 4 numbers, adapting to its declared type. */
function setUniform(gl: GL, u: { loc: WebGLUniformLocation; type: number } | undefined, v: number[]) {
    if (!u) return;
    switch (u.type) {
        case gl.FLOAT:
            gl.uniform1f(u.loc, v[0]);
            break;
        case gl.FLOAT_VEC2:
            gl.uniform2f(u.loc, v[0], v[1] ?? 0);
            break;
        case gl.FLOAT_VEC3:
            gl.uniform3f(u.loc, v[0], v[1] ?? 0, v[2] ?? 0);
            break;
        case gl.FLOAT_VEC4:
            gl.uniform4f(u.loc, v[0], v[1] ?? 0, v[2] ?? 0, v[3] ?? 0);
            break;
        case gl.INT:
        case gl.BOOL:
            gl.uniform1i(u.loc, Math.floor(v[0]));
            break;
    }
}

export default function ShaderPreview({ tab, visible }: { tab: Tab; visible: boolean }) {
    const { text, model, error: readError } = useDocText(tab, 300);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const glRef = useRef<{ gl: GL; webgl2: boolean; buffer: WebGLBuffer } | null>(null);
    const progRef = useRef<Program | null>(null);
    const [glError, setGlError] = useState<string | null>(null);
    const [errors, setErrors] = useState<ShaderError[]>([]);
    const [style, setStyle] = useState<ShaderStyle | null>(null);
    const [playing, setPlaying] = useState(true);
    const [scale, setScale] = useState(1);
    const [fps, setFps] = useState(0);
    const [contextVersion, setContextVersion] = useState(0);

    // Time/mouse state lives in refs: the render loop reads them every frame.
    const time = useRef({ t: 0, last: 0, frame: 0 });
    const mouse = useRef({ x: 0, y: 0, cx: 0, cy: 0, down: false });
    const playingRef = useRef(playing);
    playingRef.current = playing;
    const scaleRef = useRef(scale);
    scaleRef.current = scale;

    // ---- context
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const opts: WebGLContextAttributes = { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
        let gl: GL | null = canvas.getContext('webgl2', opts);
        const webgl2 = !!gl;
        if (!gl) gl = canvas.getContext('webgl', opts) as WebGLRenderingContext | null;
        if (!gl) {
            setGlError('WebGL is not available.');
            return;
        }
        const ctx = gl;
        // Keep the lose-context extension on the canvas: on a lost context getExtension returns null,
        // and a remount (React StrictMode / fast refresh) reuses this canvas after we called loseContext().
        const holder = canvas as HTMLCanvasElement & { __qcLose?: WEBGL_lose_context | null };
        holder.__qcLose ??= ctx.getExtension('WEBGL_lose_context');
        const setup = () => {
            const buffer = ctx.createBuffer()!;
            ctx.bindBuffer(ctx.ARRAY_BUFFER, buffer);
            ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), ctx.STATIC_DRAW);
            glRef.current = { gl: ctx, webgl2, buffer };
            setGlError(null);
        };

        const onLost = (e: Event) => {
            e.preventDefault(); // allows restoration
            progRef.current = null;
            glRef.current = null;
            setGlError('The WebGL context was lost. It will be restored automatically.');
            // Losses we caused (loseContext on a previous mount) can be undone right away;
            // real GPU resets are restored by the browser on its own.
            setTimeout(() => {
                if (ctx.isContextLost()) holder.__qcLose?.restoreContext();
            }, 0);
        };
        const onRestored = () => {
            setup();
            setContextVersion((v) => v + 1);
        };
        canvas.addEventListener('webglcontextlost', onLost);
        canvas.addEventListener('webglcontextrestored', onRestored);
        // A lost context (from our previous mount) is restored by onLost once its event arrives.
        if (!ctx.isContextLost()) setup();
        return () => {
            canvas.removeEventListener('webglcontextlost', onLost);
            canvas.removeEventListener('webglcontextrestored', onRestored);
            const g = glRef.current;
            if (g) {
                if (progRef.current) g.gl.deleteProgram(progRef.current.program);
                g.gl.deleteBuffer(g.buffer);
                holder.__qcLose?.loseContext();
            }
            progRef.current = null;
            glRef.current = null;
        };
    }, []);

    // ---- (re)compile on source change
    useEffect(() => {
        const g = glRef.current;
        if (!g || text == null) return;
        const { gl, webgl2 } = g;
        if (contextVersion > 0 && !gl.isBuffer(g.buffer)) {
            // Objects from a lost context are gone: recreate the quad.
            g.buffer = gl.createBuffer()!;
            gl.bindBuffer(gl.ARRAY_BUFFER, g.buffer);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
            progRef.current = null;
        }
        const wrapped = wrapShader(text, webgl2);
        setStyle(wrapped.style);
        const result = build(gl, wrapped.vertex, wrapped.fragment);
        if (result.program) {
            if (progRef.current) gl.deleteProgram(progRef.current.program);
            progRef.current = result.program;
            setErrors([]);
            if (model && !model.isDisposed()) monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
        } else {
            const errs = parseShaderLog(result.log, result.stage === 'fragment' ? wrapped.lineOffset : 0);
            const list = errs.length ? errs : [{ line: 0, message: result.log }];
            setErrors(list);
            if (model && !model.isDisposed() && result.stage === 'fragment') {
                const lc = model.getLineCount();
                monaco.editor.setModelMarkers(
                    model,
                    MARKER_OWNER,
                    list.map((e) => {
                        const line = Math.min(Math.max(1, e.line || 1), lc);
                        return { severity: monaco.MarkerSeverity.Error, message: e.message, startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: model.getLineMaxColumn(line), source: 'GLSL' };
                    }),
                );
            }
        }
    }, [text, model, contextVersion]);

    // Clear markers when the model changes or the preview goes away.
    useEffect(() => {
        return () => {
            if (model && !model.isDisposed()) monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
        };
    }, [model]);

    // ---- render loop (only while visible)
    useEffect(() => {
        if (!visible || glError) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        let raf = 0;
        let frames = 0;
        let fpsStart = performance.now();
        let lastDrawn: Program | null = null;
        time.current.last = performance.now();

        const draw = (now: number) => {
            raf = requestAnimationFrame(draw);
            const g = glRef.current;
            const p = progRef.current;
            const dpr = window.devicePixelRatio || 1;
            const w = Math.max(1, Math.round(canvas.clientWidth * dpr * scaleRef.current));
            const h = Math.max(1, Math.round(canvas.clientHeight * dpr * scaleRef.current));
            const resized = canvas.width !== w || canvas.height !== h;
            if (canvas.width !== w) canvas.width = w;
            if (canvas.height !== h) canvas.height = h;
            const dt = Math.min(0.25, (now - time.current.last) / 1000);
            time.current.last = now;
            const live = playingRef.current;
            if (live) time.current.t += dt;
            if (!g || !p) return;
            // While paused, only redraw when something changed (resize or new program).
            if (!live && !resized && p === lastDrawn) return;
            lastDrawn = p;
            const { gl } = g;
            gl.viewport(0, 0, w, h);
            gl.useProgram(p.program);
            gl.bindBuffer(gl.ARRAY_BUFFER, g.buffer);
            const attrib = p.attrib >= 0 ? p.attrib : 0;
            gl.enableVertexAttribArray(attrib);
            gl.vertexAttribPointer(attrib, 2, gl.FLOAT, false, 0, 0);
            const t = time.current.t;
            const m = mouse.current;
            const k = dpr * scaleRef.current;
            const mx = m.x * k;
            const my = h - m.y * k;
            const cx = m.cx * k;
            const cy = h - m.cy * k;
            const d = new Date();
            const u = p.uniforms;
            setUniform(gl, u.get('iTime'), [t]);
            setUniform(gl, u.get('u_time'), [t]);
            setUniform(gl, u.get('iTimeDelta'), [dt]);
            setUniform(gl, u.get('iFrame'), [time.current.frame]);
            setUniform(gl, u.get('iFrameRate'), [dt > 0 ? 1 / dt : 60]);
            setUniform(gl, u.get('iResolution'), [w, h, 1]);
            setUniform(gl, u.get('u_resolution'), [w, h]);
            // Shadertoy: xy = position while button down, zw = click position (negative when released).
            setUniform(gl, u.get('iMouse'), m.down ? [mx, my, cx, cy] : [mx, my, -Math.abs(cx), -Math.abs(cy)]);
            setUniform(gl, u.get('u_mouse'), [mx, my, m.down ? 1 : 0, 0]);
            setUniform(gl, u.get('iDate'), [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000]);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            if (!live) return;
            time.current.frame++;
            frames++;
            if (now - fpsStart >= 500) {
                setFps(Math.round((frames * 1000) / (now - fpsStart)));
                frames = 0;
                fpsStart = now;
            }
        };
        raf = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(raf);
    }, [visible, glError]);

    useEffect(() => {
        if (!playing) setFps(0);
    }, [playing]);

    const restart = () => {
        time.current.t = 0;
        time.current.frame = 0;
    };

    const toLocal = (e: React.PointerEvent) => {
        const r = e.currentTarget.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    if (readError) return <ViewerMessage tone="error" title="Cannot read shader" detail={readError} />;

    return (
        <div className="flex h-full w-full flex-col">
            <Toolbar>
                <ToolButton label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying((p) => !p)}>
                    {playing ? <Pause /> : <Play />}
                </ToolButton>
                <ToolButton label="Restart time" onClick={restart}>
                    <RotateCcw />
                </ToolButton>
                <span className="ml-1 w-14 text-[11px] text-muted-foreground tabular-nums">{playing ? `${fps} fps` : 'paused'}</span>
                <ToolSep />
                <span className="mr-1 text-[11px] text-muted-foreground">Resolution</span>
                <ToggleGroup type="single" size="sm" value={String(scale)} onValueChange={(v) => v && setScale(Number(v))}>
                    {[0.5, 1, 2].map((s) => (
                        <ToggleGroupItem key={s} value={String(s)} className="h-6 min-w-8 px-1.5 text-[11px]">
                            {s}×
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
                <ToolSpacer />
                {style && (
                    <Badge variant="outline" className="text-[10px] font-normal text-muted-foreground">
                        {style === 'shadertoy' ? 'Shadertoy' : style === 'glsl300' ? 'GLSL ES 3.00' : 'GLSL ES 1.00'}
                    </Badge>
                )}
                {glRef.current && (
                    <Badge variant="outline" className="ml-1 text-[10px] font-normal text-muted-foreground">
                        {glRef.current.webgl2 ? 'WebGL 2' : 'WebGL 1'}
                    </Badge>
                )}
            </Toolbar>
            <div className="relative min-h-0 flex-1 bg-black">
                <canvas
                    ref={canvasRef}
                    className="absolute inset-0 h-full w-full"
                    onPointerMove={(e) => {
                        const p = toLocal(e);
                        if (mouse.current.down || e.buttons === 0) {
                            mouse.current.x = p.x;
                            mouse.current.y = p.y;
                        }
                    }}
                    onPointerDown={(e) => {
                        const p = toLocal(e);
                        e.currentTarget.setPointerCapture(e.pointerId);
                        mouse.current = { x: p.x, y: p.y, cx: p.x, cy: p.y, down: true };
                    }}
                    onPointerUp={() => {
                        mouse.current.down = false;
                    }}
                />
                {text == null && <Spinner className="absolute inset-0" />}
                {glError && (
                    <div className="absolute inset-0 bg-editor">
                        <ViewerMessage tone="error" title="Shader preview unavailable" detail={glError} />
                    </div>
                )}
                {errors.length > 0 && (
                    <div className="absolute inset-x-0 bottom-0 max-h-[45%] overflow-auto border-t border-destructive/40 bg-black/85 px-3 py-2 font-mono text-[11px] leading-5 text-red-300 backdrop-blur-sm">
                        <div className="mb-1 font-sans text-[11px] font-semibold tracking-wide text-destructive uppercase">Compile error</div>
                        {errors.map((e, i) => (
                            <div key={i} className="whitespace-pre-wrap">
                                {e.line > 0 && (
                                    <button
                                        className="mr-2 text-red-200 underline decoration-dotted underline-offset-2 hover:text-white"
                                        onClick={() => revealLine(model, e.line)}
                                        disabled={!model}
                                    >
                                        line {e.line}
                                    </button>
                                )}
                                {e.message}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

/** Focuses a visible editor showing `model` at `line`, if any. */
function revealLine(model: monaco.editor.ITextModel | null, line: number) {
    if (!model) return;
    const editor = monaco.editor.getEditors().find((ed) => ed.getModel() === model);
    if (!editor) return;
    editor.revealLineInCenter(line);
    editor.setPosition({ lineNumber: line, column: 1 });
    editor.focus();
}
