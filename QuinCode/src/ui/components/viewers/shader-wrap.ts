/**
 * Wraps user fragment shaders so they run on a fullscreen quad.
 * Supports Shadertoy style (`mainImage`) and plain `void main()` shaders (GLSL ES 1.00 or 3.00),
 * and declares the standard uniforms the user didn't declare themselves.
 */

export type ShaderStyle = 'shadertoy' | 'glsl100' | 'glsl300';

export interface WrappedShader {
    style: ShaderStyle;
    vertex: string;
    fragment: string;
    /** Number of lines inserted before the user's line 1 (subtract from driver line numbers). */
    lineOffset: number;
}

const UNIFORMS: { name: string; type: string }[] = [
    { name: 'iResolution', type: 'vec3' },
    { name: 'iTime', type: 'float' },
    { name: 'iTimeDelta', type: 'float' },
    { name: 'iFrame', type: 'int' },
    { name: 'iFrameRate', type: 'float' },
    { name: 'iMouse', type: 'vec4' },
    { name: 'iDate', type: 'vec4' },
    { name: 'u_time', type: 'float' },
    { name: 'u_resolution', type: 'vec2' },
    { name: 'u_mouse', type: 'vec2' },
];

function declared(src: string, name: string): boolean {
    return new RegExp(`\\buniform\\s+(?:(?:lowp|mediump|highp)\\s+)?\\w+\\s+(?:[\\w\\s,]*,\\s*)?${name}\\b`).test(src);
}

/** Removes a leading `#version` directive, keeping line numbering intact. */
function stripVersion(src: string): { body: string; version: string | null } {
    const m = /^\s*#version\s+(\d+)(\s+es)?[^\n]*$/m.exec(src);
    if (!m) return { body: src, version: null };
    return { body: src.slice(0, m.index) + src.slice(m.index).replace(/#version[^\n]*/, ''), version: m[1] };
}

export function wrapShader(source: string, webgl2: boolean): WrappedShader {
    const { body, version } = stripVersion(source);
    const isShadertoy = /\bvoid\s+mainImage\s*\(/.test(body) && !/\bvoid\s+main\s*\(\s*(void)?\s*\)/.test(body);
    const usesOut = /^\s*(layout\s*\([^)]*\)\s*)?out\s+(lowp|mediump|highp\s+)?vec4\s+\w+/m.test(body) && !/\bgl_FragColor\b/.test(body);
    let style: ShaderStyle;
    if (isShadertoy) style = webgl2 ? 'glsl300' : 'glsl100';
    else style = webgl2 && (version === '300' || usesOut) ? 'glsl300' : 'glsl100';

    const head: string[] = [];
    if (style === 'glsl300') head.push('#version 300 es');
    head.push('#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', 'precision highp int;', '#else', 'precision mediump float;', 'precision mediump int;', '#endif');
    for (const u of UNIFORMS) if (!declared(body, u.name)) head.push(`uniform ${u.type} ${u.name};`);
    if (isShadertoy) {
        for (let i = 0; i < 4; i++) if (!declared(body, `iChannel${i}`)) head.push(`uniform sampler2D iChannel${i};`);
        if (style === 'glsl300') head.push('out vec4 qc_FragColor;');
        else head.push('#define texture texture2D', '#define textureLod(s, uv, l) texture2D(s, uv)');
    }

    const tail: string[] = [];
    if (isShadertoy) {
        tail.push('', 'void main() {', '    vec4 qc_color = vec4(0.0, 0.0, 0.0, 1.0);', '    mainImage(qc_color, gl_FragCoord.xy);', style === 'glsl300' ? '    qc_FragColor = vec4(qc_color.rgb, 1.0);' : '    gl_FragColor = vec4(qc_color.rgb, 1.0);', '}');
    }

    const fragment = head.join('\n') + '\n' + body + '\n' + tail.join('\n');
    const vertex =
        style === 'glsl300'
            ? '#version 300 es\nin vec2 a_position;\nvoid main() { gl_Position = vec4(a_position, 0.0, 1.0); }\n'
            : 'attribute vec2 a_position;\nvoid main() { gl_Position = vec4(a_position, 0.0, 1.0); }\n';
    return { style: isShadertoy ? 'shadertoy' : style, vertex, fragment, lineOffset: head.length };
}

export interface ShaderError {
    line: number; // user line (1-based) or 0 if unknown
    message: string;
}

/** Parses driver logs like `ERROR: 0:12: 'foo' : undeclared identifier`. */
export function parseShaderLog(log: string, lineOffset: number): ShaderError[] {
    const out: ShaderError[] = [];
    for (const raw of log.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        const m = /^(?:ERROR|WARNING):\s*\d+:(\d+):\s*(.*)$/.exec(line);
        if (m) out.push({ line: Math.max(0, Number(m[1]) - lineOffset), message: m[2] });
        else if (!/^\s*$/.test(line) && !/compilation errors/i.test(line)) out.push({ line: 0, message: line });
    }
    return out;
}
