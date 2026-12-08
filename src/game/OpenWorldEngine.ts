import * as THREE from "three";

export interface QuestBeacon {
  id: number;
  name: string;
  landmark: string;
  x: number;
  z: number;
  collected: boolean;
  mesh?: THREE.Group;
}

export interface WorldHudState {
  speedKmh: number;
  questsDone: number;
  questsTotal: number;
  nearestQuest: string;
  x: number;
  z: number;
  heading: number;
  beacons: QuestBeacon[];
}

export interface InputState {
  throttle: number; // -1..1
  steer: number; // -1..1
  brake: boolean;
  boost: boolean;
}

function terrainHeight(x: number, z: number): number {
  const distFromRoad = Math.min(Math.abs(x), Math.abs(z));
  const roadFlatten = Math.min(1, Math.max(0, (distFromRoad - 9) / 14));
  const wave = Math.sin(x * 0.045) * Math.cos(z * 0.045) * 3.2 + Math.sin(x * 0.11 + z * 0.09) * 0.8;
  return wave * roadFlatten;
}

export class OpenWorldEngine {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private rover: THREE.Group;
  private beacons: QuestBeacon[];
  private wheels: THREE.Mesh[] = [];
  private obstacles: { x: number; z: number; r: number }[] = [];

  private pos = new THREE.Vector3(0, 0, 12);
  private velocity = 0;
  private heading = 0;
  private rafId = 0;
  private lastTime = performance.now();
  public paused = false;

  public input: InputState = { throttle: 0, steer: 0, brake: false, boost: false };
  private onHudUpdate: (hud: WorldHudState) => void;
  private onBeaconCollected: (beacon: QuestBeacon, allDone: boolean) => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (hud: WorldHudState) => void,
    onBeaconCollected: (beacon: QuestBeacon, allDone: boolean) => void,
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onBeaconCollected = onBeaconCollected;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#dbeafe");
    this.scene.fog = new THREE.FogExp2("#dbeafe", 0.0042);

    this.camera = new THREE.PerspectiveCamera(
      60,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.2,
      450,
    );

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // Lighting
    const hemi = new THREE.HemisphereLight("#ffffff", "#334155", 1.15);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight("#fff7ed", 1.65);
    sun.position.set(55, 85, 45);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 220;
    const d = 85;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    this.scene.add(sun);

    this.buildTerrain();
    this.buildLandmarks();
    this.beacons = this.buildBeacons();
    this.rover = this.buildRover();
    this.scene.add(this.rover);

    window.addEventListener("resize", this.handleResize);
    this.loop();
  }

  private buildTerrain() {
    const geo = new THREE.PlaneGeometry(340, 340, 84, 84);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors: number[] = [];
    const cRoad = new THREE.Color("#334155");
    const cGrass = new THREE.Color("#22c55e");
    const cHill = new THREE.Color("#16a34a");

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = terrainHeight(x, z);
      pos.setY(i, y);

      const onRoad = Math.abs(x) < 7.5 || Math.abs(z) < 7.5;
      const col = onRoad ? cRoad : y > 1.2 ? cHill : cGrass;
      colors.push(col.r, col.g, col.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.05 });
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Subtle plaza grid ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(15, 18, 48),
      new THREE.MeshStandardMaterial({ color: "#007AFF", side: THREE.DoubleSide, roughness: 0.4 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    this.scene.add(ring);
  }

  private buildLandmarks() {
    const specs = [
      { x: 0, z: -48, w: 12, h: 28, d: 12, color: "#0B132B" }, // Ibrahim Labs HQ
      { x: 52, z: -38, w: 14, h: 12, d: 14, color: "#007AFF" }, // Tech Plaza
      { x: -55, z: 32, w: 16, h: 10, d: 10, color: "#0284c7" }, // Harbor Lab
      { x: 48, z: 54, w: 10, h: 18, d: 10, color: "#1e293b" }, // Solar Observatory
      { x: -46, z: -50, w: 13, h: 14, d: 13, color: "#0f172a" }, // AI Foundry
    ];

    for (const s of specs) {
      const yBase = terrainHeight(s.x, s.z);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(s.w, s.h, s.d),
        new THREE.MeshStandardMaterial({ color: s.color, roughness: 0.35, metalness: 0.3 }),
      );
      mesh.position.set(s.x, yBase + s.h / 2, s.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Glass roof trim
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(s.w + 0.6, 0.8, s.d + 0.6),
        new THREE.MeshStandardMaterial({ color: "#38BDF8", emissive: "#007AFF", emissiveIntensity: 0.4 }),
      );
      cap.position.set(s.x, yBase + s.h + 0.4, s.z);
      this.scene.add(cap);

      this.obstacles.push({ x: s.x, z: s.z, r: Math.max(s.w, s.d) * 0.6 });
    }

    // Stylised trees around avenues
    const trunkMat = new THREE.MeshStandardMaterial({ color: "#78350f" });
    const leafMat = new THREE.MeshStandardMaterial({ color: "#15803d" });
    for (let i = 0; i < 42; i++) {
      const angle = (i / 42) * Math.PI * 2;
      const rad = 28 + (i % 5) * 20;
      const x = Math.cos(angle) * rad;
      const z = Math.sin(angle) * rad;
      if (Math.abs(x) < 10 || Math.abs(z) < 10) continue;
      const y = terrainHeight(x, z);
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.4, 8), trunkMat);
      trunk.position.y = 1.2;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(2.1, 4.5, 8), leafMat);
      crown.position.y = 4.2;
      crown.castShadow = true;
      tree.add(trunk, crown);
      tree.position.set(x, y, z);
      this.scene.add(tree);
      this.obstacles.push({ x, z, r: 1.5 });
    }
  }

  private buildBeacons(): QuestBeacon[] {
    const defs = [
      { id: 1, name: "HQ Spire Key", landmark: "Ibrahim Labs HQ", x: 0, z: -32 },
      { id: 2, name: "Blue Chip Core", landmark: "Tech Plaza", x: 38, z: -30 },
      { id: 3, name: "Coastal Telemetry", landmark: "Harbor Lab", x: -40, z: 22 },
      { id: 4, name: "Solar Array Node", landmark: "Observatory", x: 34, z: 42 },
      { id: 5, name: "AI Weights Shard", landmark: "AI Foundry", x: -32, z: -38 },
      { id: 6, name: "Central Commons", landmark: "Main Boulevard", x: 0, z: 48 },
    ];

    return defs.map((d) => {
      const grp = new THREE.Group();
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.3, 0),
        new THREE.MeshStandardMaterial({
          color: "#007AFF",
          emissive: "#38BDF8",
          emissiveIntensity: 0.9,
          roughness: 0.15,
          metalness: 0.4,
        }),
      );
      crystal.position.y = 2.4;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 16, 12),
        new THREE.MeshBasicMaterial({ color: "#38BDF8", transparent: true, opacity: 0.25 }),
      );
      beam.position.y = 8;
      grp.add(crystal, beam);
      grp.position.set(d.x, terrainHeight(d.x, d.z), d.z);
      this.scene.add(grp);
      return { ...d, collected: false, mesh: grp };
    });
  }

  private buildRover(): THREE.Group {
    const car = new THREE.Group();
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.75, 4.0),
      new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.25, metalness: 0.5 }),
    );
    chassis.position.y = 0.7;
    chassis.castShadow = true;

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.65, 2.0),
      new THREE.MeshStandardMaterial({ color: "#0B132B", roughness: 0.15, metalness: 0.8 }),
    );
    cabin.position.set(0, 1.35, -0.2);
    cabin.castShadow = true;

    const lightBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.14, 0.12),
      new THREE.MeshBasicMaterial({ color: "#38BDF8" }),
    );
    lightBar.position.set(0, 0.75, -2.01);

    const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.38, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: "#111827", roughness: 0.8 });
    const coords: [number, number, number][] = [
      [-1.1, 0.45, -1.25],
      [1.1, 0.45, -1.25],
      [-1.1, 0.45, 1.25],
      [1.1, 0.45, 1.25],
    ];
    for (const [wx, wy, wz] of coords) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, wy, wz);
      w.castShadow = true;
      car.add(w);
      this.wheels.push(w);
    }

    car.add(chassis, cabin, lightBar);
    return car;
  }

  public resetPosition() {
    this.pos.set(0, terrainHeight(0, 12), 12);
    this.velocity = 0;
    this.heading = 0;
  }

  public resetQuests() {
    this.beacons.forEach((b) => {
      b.collected = false;
      if (b.mesh) b.mesh.visible = true;
    });
    this.resetPosition();
  }

  private handleResize = () => {
    if (!this.container) return;
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private loop = () => {
    this.rafId = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (!this.paused) {
      const maxSpeed = this.input.boost ? 44 : 30;
      const accel = this.input.boost ? 38 : 24;

      if (this.input.throttle !== 0) {
        this.velocity += this.input.throttle * accel * dt;
      } else {
        this.velocity *= Math.pow(0.18, dt);
      }

      if (this.input.brake) {
        this.velocity *= Math.pow(0.02, dt);
      }
      this.velocity = THREE.MathUtils.clamp(this.velocity, -14, maxSpeed);

      if (Math.abs(this.velocity) > 0.3) {
        const dirSign = this.velocity >= 0 ? 1 : -1;
        this.heading += this.input.steer * 2.2 * dt * dirSign;
      }

      const nextX = THREE.MathUtils.clamp(this.pos.x - Math.sin(this.heading) * this.velocity * dt, -145, 145);
      const nextZ = THREE.MathUtils.clamp(this.pos.z - Math.cos(this.heading) * this.velocity * dt, -145, 145);

      let blocked = false;
      for (const ob of this.obstacles) {
        const dx = nextX - ob.x;
        const dz = nextZ - ob.z;
        if (dx * dx + dz * dz < (ob.r + 1.4) * (ob.r + 1.4)) {
          blocked = true;
          break;
        }
      }

      if (!blocked) {
        this.pos.x = nextX;
        this.pos.z = nextZ;
      } else {
        this.velocity *= -0.35;
      }

      this.pos.y = terrainHeight(this.pos.x, this.pos.z);
      this.rover.position.copy(this.pos);
      this.rover.rotation.y = this.heading;

      // Spin wheels visually
      for (const w of this.wheels) {
        w.rotation.x -= this.velocity * dt * 1.4;
      }

      // Check beacon collection & spin crystals
      let nearestName = "All Quests Complete!";
      let nearestDist = Infinity;
      for (const b of this.beacons) {
        if (b.collected || !b.mesh) continue;
        b.mesh.children[0]!.rotation.y += dt * 1.8;
        b.mesh.children[0]!.position.y = 2.4 + Math.sin(now * 0.003 + b.id) * 0.35;
        const dist = Math.hypot(this.pos.x - b.x, this.pos.z - b.z);
        if (dist < 4.5) {
          b.collected = true;
          b.mesh.visible = false;
          const allDone = this.beacons.every((x) => x.collected);
          this.onBeaconCollected(b, allDone);
        } else if (dist < nearestDist) {
          nearestDist = dist;
          nearestName = `${b.name} (${Math.round(dist)}m)`;
        }
      }

      // Smooth third-person camera
      const camOffset = new THREE.Vector3(Math.sin(this.heading) * 10, 4.6, Math.cos(this.heading) * 10);
      const targetCam = this.pos.clone().add(camOffset);
      targetCam.y = Math.max(targetCam.y, terrainHeight(targetCam.x, targetCam.z) + 2.2);
      this.camera.position.lerp(targetCam, 1 - Math.pow(0.002, dt));
      this.camera.lookAt(this.pos.x, this.pos.y + 1.4, this.pos.z);

      this.onHudUpdate({
        speedKmh: Math.round(Math.abs(this.velocity) * 3.6),
        questsDone: this.beacons.filter((x) => x.collected).length,
        questsTotal: this.beacons.length,
        nearestQuest: nearestName,
        x: this.pos.x,
        z: this.pos.z,
        heading: this.heading,
        beacons: this.beacons,
      });
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.handleResize);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
