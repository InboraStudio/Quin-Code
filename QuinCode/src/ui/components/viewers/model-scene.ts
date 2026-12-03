/**
 * Owns the three.js renderer/scene/camera for the model viewer.
 * One rAF loop (only while visible), one ResizeObserver, everything disposed in `dispose()`.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { disposeObject, type LoadedModel } from './model-loader';

export interface ModelStats {
    meshes: number;
    vertices: number;
    triangles: number;
    materials: number;
    textures: number;
    animations: number;
    size: THREE.Vector3;
}

export class ModelScene {
    readonly renderer: THREE.WebGLRenderer;
    private scene = new THREE.Scene();
    private camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000);
    private controls: OrbitControls;
    private envTexture: THREE.Texture;
    private grid: THREE.GridHelper | null = null;
    private axes: THREE.AxesHelper | null = null;
    private pivot = new THREE.Group();
    private model: LoadedModel | null = null;
    private mixer: THREE.AnimationMixer | null = null;
    private action: THREE.AnimationAction | null = null;
    private clock = new THREE.Clock();
    private raf = 0;
    private running = false;
    private ro: ResizeObserver;
    private radius = 1;
    private height = 1;
    private showGrid = true;
    private showAxes = false;
    private wireframe = false;

    constructor(private container: HTMLElement) {
        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1;
        this.renderer.domElement.style.display = 'block';
        this.renderer.domElement.style.width = '100%';
        this.renderer.domElement.style.height = '100%';
        container.appendChild(this.renderer.domElement);

        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const room = new RoomEnvironment();
        this.envTexture = pmrem.fromScene(room, 0.04).texture;
        disposeObject(room);
        pmrem.dispose();
        this.scene.environment = this.envTexture;

        const hemi = new THREE.HemisphereLight(0xffffff, 0x444455, 0.6);
        const dir = new THREE.DirectionalLight(0xffffff, 1.4);
        dir.position.set(3, 6, 4);
        this.scene.add(hemi, dir, this.pivot);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.08;
        this.controls.autoRotateSpeed = 1.5;

        this.ro = new ResizeObserver(() => this.resize());
        this.ro.observe(container);
        this.resize();
        this.rebuildHelpers();
        this.resetCamera();
    }

    private resize() {
        const w = Math.max(1, this.container.clientWidth);
        const h = Math.max(1, this.container.clientHeight);
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        if (!this.running) this.renderOnce();
    }

    private renderOnce() {
        this.renderer.render(this.scene, this.camera);
    }

    private loop = () => {
        this.raf = requestAnimationFrame(this.loop);
        const dt = this.clock.getDelta();
        this.mixer?.update(dt);
        this.controls.update(dt);
        this.renderer.render(this.scene, this.camera);
    };

    setVisible(visible: boolean) {
        if (visible === this.running) return;
        this.running = visible;
        if (visible) {
            this.clock.getDelta();
            this.raf = requestAnimationFrame(this.loop);
        } else {
            cancelAnimationFrame(this.raf);
        }
    }

    /** Replaces the current model (disposing the previous one) and frames it. */
    setModel(model: LoadedModel | null) {
        this.clearModel();
        if (!model) return;
        this.model = model;
        const obj = model.object;
        obj.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(obj);
        if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        // Centre on X/Z and rest the model on the ground plane.
        const holder = new THREE.Group();
        holder.add(obj);
        obj.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
        this.pivot.add(holder);
        this.radius = Math.max(size.length() / 2, 1e-3);
        this.height = size.y;

        // Size point clouds relative to the model.
        obj.traverse((o) => {
            const pts = o as THREE.Points;
            if (pts.isPoints && pts.material instanceof THREE.PointsMaterial) pts.material.size = this.radius / 250;
        });

        if (model.animations.length) {
            this.mixer = new THREE.AnimationMixer(obj);
        }
        this.applyWireframe();
        this.rebuildHelpers();
        this.resetCamera();
    }

    private clearModel() {
        this.action = null;
        if (this.mixer) {
            this.mixer.stopAllAction();
            if (this.model) this.mixer.uncacheRoot(this.model.object);
            this.mixer = null;
        }
        for (const child of [...this.pivot.children]) {
            this.pivot.remove(child);
            disposeObject(child);
        }
        this.model?.dispose();
        this.model = null;
    }

    playAnimation(index: number | null) {
        if (!this.mixer || !this.model) return;
        this.mixer.stopAllAction();
        this.action = null;
        if (index == null) return;
        const clip = this.model.animations[index];
        if (!clip) return;
        this.action = this.mixer.clipAction(clip);
        this.action.reset().play();
    }

    setAnimationPaused(paused: boolean) {
        if (this.action) this.action.paused = paused;
    }

    stats(): ModelStats | null {
        if (!this.model) return null;
        let meshes = 0;
        let vertices = 0;
        let triangles = 0;
        const materials = new Set<THREE.Material>();
        const textures = new Set<THREE.Texture>();
        this.model.object.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!(mesh.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine)) return;
            meshes++;
            const g = mesh.geometry as THREE.BufferGeometry;
            const pos = g?.getAttribute('position');
            if (pos) {
                vertices += pos.count;
                if (mesh.isMesh) triangles += g.index ? g.index.count / 3 : pos.count / 3;
            }
            const mat = mesh.material as THREE.Material | THREE.Material[];
            for (const m of Array.isArray(mat) ? mat : [mat]) {
                if (!m) continue;
                materials.add(m);
                for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v);
            }
        });
        const size = new THREE.Box3().setFromObject(this.model.object).getSize(new THREE.Vector3());
        return { meshes, vertices, triangles: Math.round(triangles), materials: materials.size, textures: textures.size, animations: this.model.animations.length, size };
    }

    resetCamera() {
        const r = this.radius;
        const fov = THREE.MathUtils.degToRad(this.camera.fov);
        const dist = (r / Math.sin(fov / 2)) * 1.15;
        const target = new THREE.Vector3(0, this.height / 2, 0);
        const dirv = new THREE.Vector3(1, 0.65, 1.25).normalize();
        this.camera.position.copy(target).addScaledVector(dirv, dist);
        this.camera.near = Math.max(dist / 1000, 1e-4);
        this.camera.far = dist * 100;
        this.camera.updateProjectionMatrix();
        this.controls.target.copy(target);
        this.controls.minDistance = r * 0.05;
        this.controls.maxDistance = dist * 20;
        this.controls.update();
        if (!this.running) this.renderOnce();
    }

    setGrid(show: boolean) {
        this.showGrid = show;
        this.rebuildHelpers();
    }

    setAxes(show: boolean) {
        this.showAxes = show;
        this.rebuildHelpers();
    }

    setAutoRotate(on: boolean) {
        this.controls.autoRotate = on;
    }

    setWireframe(on: boolean) {
        this.wireframe = on;
        this.applyWireframe();
    }

    private applyWireframe() {
        this.model?.object.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            const mat = mesh.material as THREE.Material | THREE.Material[];
            for (const m of Array.isArray(mat) ? mat : [mat]) {
                if (m && 'wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = this.wireframe;
            }
        });
        if (!this.running) this.renderOnce();
    }

    private rebuildHelpers() {
        for (const h of [this.grid, this.axes]) {
            if (!h) continue;
            this.scene.remove(h);
            h.geometry.dispose();
            (Array.isArray(h.material) ? h.material : [h.material]).forEach((m) => m.dispose());
        }
        this.grid = null;
        this.axes = null;
        const extent = Math.max(this.radius * 4, 1);
        // Round grid size to a "nice" power of ten multiple so cells stay readable.
        const step = Math.pow(10, Math.floor(Math.log10(extent / 10)));
        const size = Math.ceil(extent / step) * step;
        if (this.showGrid) {
            this.grid = new THREE.GridHelper(size, Math.round(size / step), 0x6b6b78, 0x3a3a44);
            const mats = Array.isArray(this.grid.material) ? this.grid.material : [this.grid.material];
            mats.forEach((m) => {
                m.transparent = true;
                m.opacity = 0.6;
                m.depthWrite = false;
            });
            this.scene.add(this.grid);
        }
        if (this.showAxes) {
            this.axes = new THREE.AxesHelper(this.radius * 1.2);
            this.scene.add(this.axes);
        }
        if (!this.running) this.renderOnce();
    }

    dispose() {
        this.setVisible(false);
        this.ro.disconnect();
        this.clearModel();
        this.showGrid = this.showAxes = false;
        this.rebuildHelpers();
        this.controls.dispose();
        this.envTexture.dispose();
        this.scene.environment = null;
        this.renderer.dispose();
        this.renderer.forceContextLoss();
        this.renderer.domElement.remove();
    }
}
