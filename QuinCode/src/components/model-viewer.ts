// 3D Model Viewer Component - WebGL-based 3D model viewer with Three.js
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';

export class ModelViewer {
    private container: HTMLElement | null = null;
    private canvas: HTMLCanvasElement | null = null;
    private currentModelPath: string | null = null;
    private currentModelData: ArrayBuffer | null = null;
    private editorToHide: HTMLElement | null = null;

    // Three.js core objects
    private scene: THREE.Scene | null = null;
    private camera: THREE.PerspectiveCamera | null = null;
    private renderer: THREE.WebGLRenderer | null = null;
    private controls: OrbitControls | null = null;

    // Lighting
    private ambientLight: THREE.AmbientLight | null = null;
    private directionalLight: THREE.DirectionalLight | null = null;

    // Current model
    private currentModel: THREE.Object3D | null = null;

    // Animation
    private animationFrameId: number | null = null;
    private isActive: boolean = false;

    // Wireframe mode
    private wireframeMode: boolean = false;

    // Supported formats
    private static readonly SUPPORTED_FORMATS = [
        'obj', 'fbx', 'gltf', 'glb', 'dae', 'stl'
    ];

    init(): void {
        // Container will be created dynamically
    }

    private createContainer(parentContainer: HTMLElement): void {
        this.container = document.createElement('div');
        this.container.id = `model-viewer-container-${Date.now()}`;
        this.container.className = 'model-viewer-container hidden';
        this.container.innerHTML = `
            <div class="model-viewer-header">
                <div class="model-viewer-title">
                    <span class="material-icons preview-icon">view_in_ar</span>
                    <span class="model-viewer-name"></span>
                </div>
                <div class="model-viewer-controls">
                    <button class="model-viewer-btn" id="model-info-toggle" title="Toggle Info Panel (I)">
                        <span class="material-icons">info</span>
                    </button>
                    <button class="model-viewer-btn" id="model-wireframe" title="Toggle Wireframe (W)">
                        <span class="material-icons">grid_on</span>
                    </button>
                    <button class="model-viewer-btn" id="model-reset-view" title="Reset View (R)">
                        <span class="material-icons">restart_alt</span>
                    </button>
                    <button class="model-viewer-btn" id="model-zoom-in" title="Zoom In (+)">
                        <span class="material-icons">zoom_in</span>
                    </button>
                    <button class="model-viewer-btn" id="model-zoom-out" title="Zoom Out (-)">
                        <span class="material-icons">zoom_out</span>
                    </button>
                    <button class="model-viewer-btn" id="model-fullscreen" title="Fullscreen (F)">
                        <span class="material-icons">fullscreen</span>
                    </button>
                </div>
            </div>
            <div class="model-viewer-content">
                <div class="model-viewer-canvas-wrapper">
                    <canvas class="model-viewer-canvas"></canvas>
                    <div class="model-loading-spinner hidden">
                        <div class="spinner"></div>
                        <p>Loading 3D Model...</p>
                    </div>
                </div>
                <div class="model-viewer-info">
                    <div class="model-info-row">
                        <span class="info-label">Vertices:</span>
                        <span class="info-value" id="model-vertices">-</span>
                    </div>
                    <div class="model-info-row">
                        <span class="info-label">Faces:</span>
                        <span class="info-value" id="model-faces">-</span>
                    </div>
                    <div class="model-info-row">
                        <span class="info-label">File Size:</span>
                        <span class="info-value" id="model-size">-</span>
                    </div>
                    <div class="model-info-row">
                        <span class="info-label">Format:</span>
                        <span class="info-value" id="model-format">-</span>
                    </div>
                    <div class="model-info-row">
                        <span class="info-label">Path:</span>
                        <span class="info-value" id="model-path">-</span>
                    </div>
                    <div class="model-info-hint">
                        <p><strong>Controls:</strong></p>
                        <p>• Left Mouse: Rotate</p>
                        <p>• Right Mouse: Pan</p>
                        <p>• Scroll: Zoom</p>
                    </div>
                </div>
            </div>
        `;

        // Insert into parent container instead of editor area
        parentContainer.appendChild(this.container);

        this.canvas = this.container.querySelector('.model-viewer-canvas') as HTMLCanvasElement;
        
        // Let it resize properly in flex container
        this.container.style.position = 'absolute';
        this.container.style.top = '0';
        this.container.style.left = '0';
        this.container.style.width = '100%';
        this.container.style.height = '100%';
        this.container.style.zIndex = '10';
        this.container.style.backgroundColor = 'var(--background)';
    }

    private setupEventListeners(): void {
        if (!this.container) return;

        const infoToggleBtn = this.container.querySelector('#model-info-toggle');
        const wireframeBtn = this.container.querySelector('#model-wireframe');
        const resetViewBtn = this.container.querySelector('#model-reset-view');
        const zoomInBtn = this.container.querySelector('#model-zoom-in');
        const zoomOutBtn = this.container.querySelector('#model-zoom-out');
        const fullscreenBtn = this.container.querySelector('#model-fullscreen');

        infoToggleBtn?.addEventListener('click', () => this.toggleInfoPanel());
        wireframeBtn?.addEventListener('click', () => this.toggleWireframe());
        resetViewBtn?.addEventListener('click', () => this.resetView());
        zoomInBtn?.addEventListener('click', () => this.zoomIn());
        zoomOutBtn?.addEventListener('click', () => this.zoomOut());
        fullscreenBtn?.addEventListener('click', () => this.toggleFullscreen());

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (!this.isActive || this.container?.classList.contains('hidden')) return;

            if (e.key === 'i' || e.key === 'I') this.toggleInfoPanel();
            if (e.key === 'w' || e.key === 'W') this.toggleWireframe();
            if (e.key === 'r' || e.key === 'R') this.resetView();
            if (e.key === '+' || e.key === '=') this.zoomIn();
            if (e.key === '-') this.zoomOut();
            if (e.key === 'f' || e.key === 'F') this.toggleFullscreen();
        });

        // Handle window resize
        window.addEventListener('resize', () => {
            if (this.isActive) {
                this.handleResize();
            }
        });
    }

    private initThreeJS(): void {
        if (!this.canvas) return;

        // Create scene
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x1e1e1e); // Dark background

        // Create camera
        const width = this.canvas.clientWidth || 800;
        const height = this.canvas.clientHeight || 600;
        this.camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 2000);
        this.camera.position.set(5, 5, 5);
        this.camera.lookAt(0, 0, 0);

        // Create renderer
        this.renderer = new THREE.WebGLRenderer({
            canvas: this.canvas,
            antialias: true,
            alpha: true
        });
        this.renderer.setSize(width, height);
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        // Add lighting
        this.ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
        this.scene.add(this.ambientLight);

        this.directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
        this.directionalLight.position.set(10, 10, 10);
        this.directionalLight.castShadow = true;
        this.scene.add(this.directionalLight);

        // Add grid helper
        const gridHelper = new THREE.GridHelper(20, 20, 0x444444, 0x222222);
        this.scene.add(gridHelper);

        // Add axes helper
        const axesHelper = new THREE.AxesHelper(5);
        this.scene.add(axesHelper);

        // Setup orbit controls
        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.05;
        this.controls.screenSpacePanning = false;
        this.controls.minDistance = 1;
        this.controls.maxDistance = 100;
        this.controls.maxPolarAngle = Math.PI;
    }

    private animate(): void {
        if (!this.isActive || !this.renderer || !this.scene || !this.camera || !this.controls) {
            return;
        }

        this.animationFrameId = requestAnimationFrame(() => this.animate());
        this.controls.update();
        this.renderer.render(this.scene, this.camera);
    }

    private stopAnimation(): void {
        if (this.animationFrameId !== null) {
            cancelAnimationFrame(this.animationFrameId);
            this.animationFrameId = null;
        }
    }

    static isModelFile(fileName: string): boolean {
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        return ModelViewer.SUPPORTED_FORMATS.includes(ext);
    }

    async showModel(
        modelData: ArrayBuffer, 
        fileName: string, 
        filePath: string, 
        fileSize: number,
        parentContainer: HTMLElement,
        editorContainer: HTMLElement
    ): Promise<void> {
        this.editorToHide = editorContainer;

        if (!this.container) {
            this.createContainer(parentContainer);
            this.setupEventListeners();
        } else if (this.container.parentElement !== parentContainer) {
            parentContainer.appendChild(this.container);
        }

        this.currentModelPath = filePath;
        this.currentModelData = modelData;
        this.isActive = true;

        const nameElement = this.container?.querySelector('.model-viewer-name');
        const sizeEl = this.container?.querySelector('#model-size');
        const formatEl = this.container?.querySelector('#model-format');
        const pathEl = this.container?.querySelector('#model-path');
        const spinner = this.container?.querySelector('.model-loading-spinner');

        if (nameElement) nameElement.textContent = fileName;
        if (sizeEl) sizeEl.textContent = this.formatFileSize(fileSize);
        if (pathEl) pathEl.textContent = filePath;

        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        if (formatEl) formatEl.textContent = ext.toUpperCase();

        // Show loading spinner
        spinner?.classList.remove('hidden');

        // Initialize Three.js if not already done
        if (!this.scene) {
            this.initThreeJS();
        }

        // Load the model
        try {
            await this.loadModel(modelData, ext);
            spinner?.classList.add('hidden');

            // Show the viewer first
            this.container?.classList.remove('hidden');

            // Hide the editor
            if (this.editorToHide) {
                this.editorToHide.classList.add('hidden');
            }

            // Force resize to ensure canvas fills properly
            setTimeout(() => {
                this.handleResize();
            }, 100);

            // Start animation loop
            this.animate();
        } catch (error) {
            spinner?.classList.add('hidden');
            console.error('Failed to load 3D model:', error);
            alert(`Failed to load 3D model: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
    }

    private async loadModel(data: ArrayBuffer, format: string): Promise<void> {
        if (!this.scene) return;

        // Remove existing model
        if (this.currentModel) {
            this.scene.remove(this.currentModel);
            this.disposeObject(this.currentModel);
            this.currentModel = null;
        }

        // Convert ArrayBuffer to Blob URL for loaders
        const blob = new Blob([data]);
        const url = URL.createObjectURL(blob);

        try {
            let object: THREE.Object3D | null = null;

            switch (format) {
                case 'obj':
                    object = await this.loadOBJ(url);
                    break;
                case 'fbx':
                    object = await this.loadFBX(url);
                    break;
                case 'gltf':
                case 'glb':
                    object = await this.loadGLTF(url);
                    break;
                default:
                    throw new Error(`Unsupported format: ${format}`);
            }

            if (object) {
                this.currentModel = object;
                this.scene.add(object);

                // Center and scale model
                this.centerAndScaleModel(object);

                // Update info
                this.updateModelInfo(object);
            }
        } finally {
            // Clean up blob URL
            URL.revokeObjectURL(url);
        }
    }

    private loadOBJ(url: string): Promise<THREE.Object3D> {
        return new Promise((resolve, reject) => {
            const loader = new OBJLoader();
            loader.load(
                url,
                (object) => {
                    // Apply default material if needed
                    object.traverse((child) => {
                        if ((child as THREE.Mesh).isMesh) {
                            const mesh = child as THREE.Mesh;
                            if (!mesh.material) {
                                mesh.material = new THREE.MeshStandardMaterial({
                                    color: 0x888888,
                                    metalness: 0.3,
                                    roughness: 0.7
                                });
                            }
                        }
                    });
                    resolve(object);
                },
                undefined,
                (error) => reject(error)
            );
        });
    }

    private loadFBX(url: string): Promise<THREE.Object3D> {
        return new Promise((resolve, reject) => {
            const loader = new FBXLoader();
            loader.load(
                url,
                (object) => resolve(object),
                undefined,
                (error) => reject(error)
            );
        });
    }

    private loadGLTF(url: string): Promise<THREE.Object3D> {
        return new Promise((resolve, reject) => {
            const loader = new GLTFLoader();
            loader.load(
                url,
                (gltf) => resolve(gltf.scene),
                undefined,
                (error) => reject(error)
            );
        });
    }

    private centerAndScaleModel(object: THREE.Object3D): void {
        // Compute bounding box
        const box = new THREE.Box3().setFromObject(object);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        // Center the model
        object.position.x = -center.x;
        object.position.y = -center.y;
        object.position.z = -center.z;

        // Scale to fit in view
        const maxDim = Math.max(size.x, size.y, size.z);
        const scale = 5 / maxDim;
        object.scale.setScalar(scale);

        // Update camera position based on model size
        if (this.camera) {
            const distance = maxDim * 2;
            this.camera.position.set(distance, distance, distance);
            this.camera.lookAt(0, 0, 0);
        }

        if (this.controls) {
            this.controls.target.set(0, 0, 0);
            this.controls.update();
        }
    }

    private updateModelInfo(object: THREE.Object3D): void {
        let vertices = 0;
        let faces = 0;

        object.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
                const mesh = child as THREE.Mesh;
                const geometry = mesh.geometry;
                if (geometry) {
                    vertices += geometry.attributes.position?.count || 0;
                    if (geometry.index) {
                        faces += geometry.index.count / 3;
                    } else {
                        faces += (geometry.attributes.position?.count || 0) / 3;
                    }
                }
            }
        });

        const verticesEl = this.container?.querySelector('#model-vertices');
        const facesEl = this.container?.querySelector('#model-faces');

        if (verticesEl) verticesEl.textContent = vertices.toLocaleString();
        if (facesEl) facesEl.textContent = Math.floor(faces).toLocaleString();
    }

    private toggleWireframe(): void {
        this.wireframeMode = !this.wireframeMode;

        if (this.currentModel) {
            this.currentModel.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                    const mesh = child as THREE.Mesh;
                    if (Array.isArray(mesh.material)) {
                        mesh.material.forEach(mat => {
                            if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshPhongMaterial) {
                                mat.wireframe = this.wireframeMode;
                            }
                        });
                    } else {
                        const mat = mesh.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.MeshPhongMaterial;
                        if (mat) {
                            mat.wireframe = this.wireframeMode;
                        }
                    }
                }
            });
        }
    }

    private toggleInfoPanel(): void {
        const infoPanel = this.container?.querySelector('.model-viewer-info');
        if (infoPanel) {
            infoPanel.classList.toggle('visible');
            // Trigger resize to adjust canvas
            this.handleResize();
        }
    }

    private resetView(): void {
        if (this.currentModel && this.camera && this.controls) {
            const box = new THREE.Box3().setFromObject(this.currentModel);
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z);
            const distance = maxDim * 2;

            this.camera.position.set(distance, distance, distance);
            this.camera.lookAt(0, 0, 0);
            this.controls.target.set(0, 0, 0);
            this.controls.update();
        }
    }

    private zoomIn(): void {
        if (this.camera && this.controls) {
            const direction = new THREE.Vector3();
            this.camera.getWorldDirection(direction);
            this.camera.position.addScaledVector(direction, 0.5);
            this.controls.update();
        }
    }

    private zoomOut(): void {
        if (this.camera && this.controls) {
            const direction = new THREE.Vector3();
            this.camera.getWorldDirection(direction);
            this.camera.position.addScaledVector(direction, -0.5);
            this.controls.update();
        }
    }

    private toggleFullscreen(): void {
        if (!document.fullscreenElement) {
            this.container?.requestFullscreen();
        } else {
            document.exitFullscreen();
        }
    }

    private handleResize(): void {
        if (!this.canvas || !this.camera || !this.renderer) return;

        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;

        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(width, height);
    }

    hide(): void {
        this.container?.classList.add('hidden');
        this.isActive = false;
        this.stopAnimation();

        // Show the editor
        if (this.editorToHide) {
            this.editorToHide.classList.remove('hidden');
            this.editorToHide = null;
        }

        this.currentModelPath = null;
    }

    private disposeObject(object: THREE.Object3D): void {
        object.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
                const mesh = child as THREE.Mesh;
                if (mesh.geometry) {
                    mesh.geometry.dispose();
                }
                if (mesh.material) {
                    if (Array.isArray(mesh.material)) {
                        mesh.material.forEach(mat => mat.dispose());
                    } else {
                        mesh.material.dispose();
                    }
                }
            }
        });
    }

    dispose(): void {
        this.stopAnimation();

        if (this.currentModel && this.scene) {
            this.scene.remove(this.currentModel);
            this.disposeObject(this.currentModel);
        }

        if (this.renderer) {
            this.renderer.dispose();
        }

        if (this.controls) {
            this.controls.dispose();
        }

        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.controls = null;
        this.currentModel = null;
    }

    private formatFileSize(bytes: number): string {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
    }
}
