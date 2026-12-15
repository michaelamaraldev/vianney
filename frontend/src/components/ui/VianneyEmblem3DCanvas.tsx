import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { useReducedMotion } from "motion/react";
import { cn } from "../../lib/utils";
import {
  BACK_PLATE_SPEC,
  FRONT_PLATE_SPEC,
  HANDS_SHAPES,
} from "./vianneyEmblemGeometry";

export interface VianneyEmblem3DCanvasProps {
  size?: number;
  className?: string;
  title?: string;
  onError?: () => void;
}

const DEG_TO_RAD = Math.PI / 180;
const IDLE_AMP_Y = 5 * DEG_TO_RAD;
const IDLE_AMP_X = 2 * DEG_TO_RAD;
const HOVER_MAX_Y = 24 * DEG_TO_RAD;
const HOVER_MAX_X = 18 * DEG_TO_RAD;
const DRAG_MAX_X = Math.PI * 0.46;
const DRAG_SENSITIVITY = 0.014;
const REDUCED_ROT_Y = 0.18;
const REDUCED_ROT_X = -0.08;

function createRoundedRectShape(
  width: number,
  height: number,
  radius: number,
): THREE.Shape {
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.absarc(hw - r, -hh + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(hw, hh - r);
  shape.absarc(hw - r, hh - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-hw + r, hh);
  shape.absarc(-hw + r, hh - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hw, -hh + r);
  shape.absarc(-hw + r, -hh + r, r, Math.PI, Math.PI * 1.5, false);
  shape.closePath();

  return shape;
}

function normalizeAngle(angle: number): number {
  const twoPi = Math.PI * 2;
  let wrapped = (angle + Math.PI) % twoPi;
  if (wrapped < 0) wrapped += twoPi;
  return wrapped - Math.PI;
}

interface InteractionState {
  isHovered: boolean;
  isDragging: boolean;
  hoverTargetX: number;
  hoverTargetY: number;
  dragTargetX: number;
  dragTargetY: number;
  lastPointerX: number;
  lastPointerY: number;
  rotX: number;
  rotY: number;
  velX: number;
  velY: number;
}

export default function VianneyEmblem3DCanvas({
  size = 140,
  className,
  title = "Passe o mouse ou arraste para girar em 3D",
  onError,
}: VianneyEmblem3DCanvasProps) {
  const shouldReduceMotion = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const interactionRef = useRef<InteractionState>({
    isHovered: false,
    isDragging: false,
    hoverTargetX: 0,
    hoverTargetY: 0,
    dragTargetX: 0,
    dragTargetY: 0,
    lastPointerX: 0,
    lastPointerY: 0,
    rotX: 0,
    rotY: 0,
    velX: 0,
    velY: 0,
  });

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envRT: THREE.WebGLRenderTarget | null = null;
    let rafId = 0;

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      onErrorRef.current?.();
    };

    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(size, size, false);
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;

      const domElement = renderer.domElement;
      domElement.style.width = `${size}px`;
      domElement.style.height = `${size}px`;
      domElement.style.display = "block";
      domElement.setAttribute("role", "img");
      domElement.setAttribute("aria-label", "Emblema 3D Vianney");
      domElement.addEventListener("webglcontextlost", handleContextLost, false);

      host.innerHTML = "";
      host.appendChild(domElement);

      const scene = new THREE.Scene();
      scene.environmentIntensity = 0.85;

      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
      camera.position.set(0, 0, 4.6);
      camera.lookAt(0, 0, 0);

      // Studio environment lighting (100% procedural/offline, CSP-safe)
      pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnvironment = new RoomEnvironment();
      envRT = pmremGenerator.fromScene(roomEnvironment, 0.04);
      scene.environment = envRT.texture;
      roomEnvironment.dispose();

      // Clean key light (front-top) + rim light (side-back) for bevel & thickness contrast
      const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
      keyLight.position.set(2.4, 3.2, 4.6);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0xe8f9fb, 0.55);
      rimLight.position.set(-3.6, 1.4, -2.2);
      scene.add(rimLight);

      // Centered emblem group
      const emblemGroup = new THREE.Group();
      scene.add(emblemGroup);

      // 1. Back Navy Plate
      const backShape = createRoundedRectShape(
        BACK_PLATE_SPEC.width,
        BACK_PLATE_SPEC.height,
        BACK_PLATE_SPEC.radius,
      );
      const backGeometry = new THREE.ExtrudeGeometry(backShape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.035,
        bevelSegments: 6,
        curveSegments: 16,
      });
      const backMaterial = new THREE.MeshPhysicalMaterial({
        color: "#111A4A",
        roughness: 0.32,
        metalness: 0.06,
        clearcoat: 0.72,
        clearcoatRoughness: 0.2,
      });
      geometries.push(backGeometry);
      materials.push(backMaterial);

      const backMesh = new THREE.Mesh(backGeometry, backMaterial);
      backMesh.position.set(BACK_PLATE_SPEC.cx, BACK_PLATE_SPEC.cy, -0.2);
      backMesh.rotation.z = BACK_PLATE_SPEC.angleRad;
      emblemGroup.add(backMesh);

      // 2. Front Turquoise Plate
      const frontShape = createRoundedRectShape(
        FRONT_PLATE_SPEC.width,
        FRONT_PLATE_SPEC.height,
        FRONT_PLATE_SPEC.radius,
      );
      const frontGeometry = new THREE.ExtrudeGeometry(frontShape, {
        depth: 0.17,
        bevelEnabled: true,
        bevelThickness: 0.05,
        bevelSize: 0.04,
        bevelSegments: 8,
        curveSegments: 16,
      });
      const frontMaterial = new THREE.MeshPhysicalMaterial({
        color: "#1EA7B4",
        roughness: 0.22,
        metalness: 0.04,
        clearcoat: 0.92,
        clearcoatRoughness: 0.12,
      });
      geometries.push(frontGeometry);
      materials.push(frontMaterial);

      const frontMesh = new THREE.Mesh(frontGeometry, frontMaterial);
      frontMesh.position.set(FRONT_PLATE_SPEC.cx, FRONT_PLATE_SPEC.cy, -0.02);
      frontMesh.rotation.z = FRONT_PLATE_SPEC.angleRad;
      emblemGroup.add(frontMesh);

      // 3. White Intertwined Hands in High Relief
      const handsMaterial = new THREE.MeshPhysicalMaterial({
        color: "#FFFFFF",
        roughness: 0.16,
        metalness: 0.02,
        clearcoat: 0.88,
        clearcoatRoughness: 0.08,
      });
      materials.push(handsMaterial);

      for (const shapeData of HANDS_SHAPES) {
        if (shapeData.outer.length < 3) continue;

        const handShape = new THREE.Shape();
        handShape.moveTo(shapeData.outer[0][0], shapeData.outer[0][1]);
        for (let i = 1; i < shapeData.outer.length; i += 1) {
          handShape.lineTo(shapeData.outer[i][0], shapeData.outer[i][1]);
        }
        handShape.closePath();

        for (const holePts of shapeData.holes) {
          if (holePts.length < 3) continue;
          const holePath = new THREE.Path();
          holePath.moveTo(holePts[0][0], holePts[0][1]);
          for (let i = 1; i < holePts.length; i += 1) {
            holePath.lineTo(holePts[i][0], holePts[i][1]);
          }
          holePath.closePath();
          handShape.holes.push(holePath);
        }

        const handGeometry = new THREE.ExtrudeGeometry(handShape, {
          depth: 0.055,
          bevelEnabled: true,
          bevelThickness: 0.02,
          bevelSize: 0.012,
          bevelSegments: 4,
          curveSegments: 8,
        });
        geometries.push(handGeometry);

        const handMesh = new THREE.Mesh(handGeometry, handsMaterial);
        handMesh.position.set(0, 0, 0.185);
        emblemGroup.add(handMesh);
      }

      if (shouldReduceMotion) {
        emblemGroup.rotation.set(REDUCED_ROT_X, REDUCED_ROT_Y, 0);
        renderer.render(scene, camera);
      } else {
        const activeRenderer = renderer;
        let lastTime = performance.now();
        const startTime = lastTime;

        const animate = (now: number) => {
          rafId = requestAnimationFrame(animate);

          const dt = Math.min((now - lastTime) / 1000, 0.05);
          lastTime = now;
          const elapsed = (now - startTime) / 1000;

          const state = interactionRef.current;

          let targetX: number;
          let targetY: number;
          let stiffness: number;
          let damping: number;

          if (state.isDragging) {
            targetX = state.dragTargetX;
            targetY = state.dragTargetY;
            stiffness = 190;
            damping = 22;
          } else if (state.isHovered) {
            targetX = state.hoverTargetX;
            targetY = state.hoverTargetY;
            stiffness = 105;
            damping = 15;
          } else {
            targetY = Math.sin(elapsed * 0.85) * IDLE_AMP_Y;
            targetX = Math.cos(elapsed * 0.65) * IDLE_AMP_X;
            stiffness = 75;
            damping = 13;
          }

          const accX = (targetX - state.rotX) * stiffness - state.velX * damping;
          const accY = (targetY - state.rotY) * stiffness - state.velY * damping;

          state.velX += accX * dt;
          state.velY += accY * dt;
          state.rotX += state.velX * dt;
          state.rotY += state.velY * dt;

          emblemGroup.rotation.x = state.rotX;
          emblemGroup.rotation.y = state.rotY;

          activeRenderer.render(scene, camera);
        };

        rafId = requestAnimationFrame(animate);
      }
    } catch {
      onErrorRef.current?.();
    }

    return () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      for (const geo of geometries) {
        geo.dispose();
      }
      for (const mat of materials) {
        mat.dispose();
      }
      envRT?.dispose();
      pmremGenerator?.dispose();
      if (renderer) {
        renderer.domElement.removeEventListener(
          "webglcontextlost",
          handleContextLost,
        );
        renderer.dispose();
      }
      if (host) {
        host.innerHTML = "";
      }
    };
  }, [size, shouldReduceMotion]);

  const handlePointerEnter = () => {
    if (shouldReduceMotion) return;
    interactionRef.current.isHovered = true;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (shouldReduceMotion) return;
    const state = interactionRef.current;
    state.isDragging = true;
    state.lastPointerX = event.clientX;
    state.lastPointerY = event.clientY;
    state.dragTargetX = state.rotX;
    state.dragTargetY = state.rotY;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (shouldReduceMotion) return;
    const state = interactionRef.current;

    if (state.isDragging) {
      const dx = event.clientX - state.lastPointerX;
      const dy = event.clientY - state.lastPointerY;
      state.lastPointerX = event.clientX;
      state.lastPointerY = event.clientY;

      state.dragTargetY += dx * DRAG_SENSITIVITY;
      state.dragTargetX = Math.max(
        -DRAG_MAX_X,
        Math.min(DRAG_MAX_X, state.dragTargetX + dy * DRAG_SENSITIVITY),
      );
      return;
    }

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const clampedX = Math.max(
      0,
      Math.min(1, (event.clientX - rect.left) / rect.width),
    );
    const clampedY = Math.max(
      0,
      Math.min(1, (event.clientY - rect.top) / rect.height),
    );

    const nx = (clampedX - 0.5) * 2;
    const ny = (clampedY - 0.5) * 2;

    state.isHovered = true;
    state.hoverTargetY = nx * HOVER_MAX_Y;
    state.hoverTargetX = ny * HOVER_MAX_X;
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = interactionRef.current;
    if (!state.isDragging) return;
    state.isDragging = false;
    state.isHovered = false;
    state.hoverTargetX = 0;
    state.hoverTargetY = 0;
    state.rotY = normalizeAngle(state.rotY);
    state.dragTargetY = state.rotY;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handlePointerLeave = () => {
    const state = interactionRef.current;
    state.isHovered = false;
    state.hoverTargetX = 0;
    state.hoverTargetY = 0;
  };

  return (
    <div
      ref={containerRef}
      title={shouldReduceMotion ? undefined : title}
      onPointerEnter={handlePointerEnter}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={handlePointerLeave}
      className={cn(
        "relative inline-flex flex-col items-center justify-center select-none touch-none",
        !shouldReduceMotion && "cursor-grab active:cursor-grabbing",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <div
        ref={canvasHostRef}
        className="h-full w-full"
        style={{ width: size, height: size }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full"
        style={{
          width: Math.round(size * 0.48),
          height: 5,
          background:
            "radial-gradient(ellipse at center, rgba(10, 16, 51, 0.06) 0%, rgba(10, 16, 51, 0) 74%)",
        }}
      />
    </div>
  );
}
