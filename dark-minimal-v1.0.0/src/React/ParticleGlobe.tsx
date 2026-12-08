import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Geometry,
  Mesh,
  Program,
  Renderer,
  Sphere,
  Transform,
} from "ogl";

type GlobeData = {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  types: Float32Array;
  progress: Float32Array;
  phases: Float32Array;
  seeds: Float32Array;
};

type Route = {
  from: [number, number];
  to: [number, number];
};

const routes: Route[] = [
  { from: [1.3, 36.8], to: [51.5, -0.1] },
  { from: [51.5, -0.1], to: [40.7, -74] },
  { from: [1.3, 36.8], to: [1.3, 103.8] },
  { from: [35.7, 139.7], to: [-33.9, 151.2] },
  { from: [40.7, -74], to: [-23.6, -46.6] },
  { from: [25.2, 55.3], to: [51.5, -0.1] },
  { from: [1.3, 103.8], to: [35.7, 139.7] },
];

const vertexShader = `
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;

  attribute vec3 position;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aType;
  attribute float aProgress;
  attribute float aPhase;
  attribute float aSeed;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vFacing;
  varying float vType;
  varying float vProgress;
  varying float vPhase;
  varying float vSeed;

  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 viewNormal = normalize((modelViewMatrix * vec4(normalize(position), 0.0)).xyz);
    vFacing = dot(viewNormal, normalize(-viewPosition.xyz));
    vColor = aColor;
    vType = aType;
    vProgress = aProgress;
    vPhase = aPhase;
    vSeed = aSeed;

    float depth = max(1.0, -viewPosition.z);
    float size = aSize;
    if (aType > 0.5 && aType < 1.5) {
      size += 0.55 * (0.5 + 0.5 * sin(uTime * 2.0 + aPhase * 6.283));
    }
    gl_PointSize = clamp(size * uPixelRatio * (8.0 / depth), 1.0, 6.0 * uPixelRatio);
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const fragmentShader = `
  precision highp float;

  uniform float uTime;

  varying vec3 vColor;
  varying float vFacing;
  varying float vType;
  varying float vProgress;
  varying float vPhase;
  varying float vSeed;

  void main() {
    if (vFacing < 0.015) discard;

    float radius = length(gl_PointCoord - 0.5);
    float core = 1.0 - smoothstep(0.12, 0.48, radius);
    float twinkle = 0.78 + 0.22 * sin(uTime * 1.7 + vSeed * 6.283);
    float facing = smoothstep(0.0, 0.8, vFacing);
    float alpha = 0.82 * facing * twinkle;
    vec3 color = vColor;

    if (vType > 0.5 && vType < 1.5) {
      float traveler = fract(uTime * 0.12 + vPhase);
      float distanceToTraveler = abs(vProgress - traveler);
      distanceToTraveler = min(distanceToTraveler, 1.0 - distanceToTraveler);
      float pulse = exp(-distanceToTraveler * distanceToTraveler * 1300.0);
      alpha = (0.12 + pulse * 0.88) * facing;
      color *= 0.8 + pulse * 1.6;
    } else if (vType > 1.5) {
      alpha = 0.16 * facing;
    }

    float glow = exp(-radius * 8.0) * 0.18;
    gl_FragColor = vec4(color, alpha * (core + glow));
  }
`;

const shellVertexShader = `
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;

  attribute vec3 position;
  attribute vec3 normal;

  varying vec3 vNormal;
  varying vec3 vViewPosition;

  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = viewPosition.xyz;
    vNormal = normalize((modelViewMatrix * vec4(normal, 0.0)).xyz);
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const shellFragmentShader = `
  precision highp float;

  varying vec3 vNormal;
  varying vec3 vViewPosition;

  void main() {
    float facing = max(dot(normalize(vNormal), normalize(-vViewPosition)), 0.0);
    float atmosphere = pow(1.0 - facing, 2.4);
    vec3 deepSpace = vec3(0.008, 0.015, 0.022);
    vec3 rimLight = vec3(0.10, 0.43, 0.27);
    gl_FragColor = vec4(deepSpace + rimLight * atmosphere * 0.8, 1.0);
  }
`;

function makeVector(latitude: number, longitude: number, radius = 1) {
  const lat = (latitude * Math.PI) / 180;
  const lon = (longitude * Math.PI) / 180;
  const cosLat = Math.cos(lat);

  return [
    cosLat * Math.sin(lon) * radius,
    Math.sin(lat) * radius,
    cosLat * Math.cos(lon) * radius,
  ];
}

function makeGlobeData(
  mask: Uint8ClampedArray,
  maskWidth: number,
  maskHeight: number,
  candidateCount: number,
): GlobeData {
  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  const types: number[] = [];
  const progress: number[] = [];
  const phases: number[] = [];
  const seeds: number[] = [];
  let seed = 8147;

  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const addPoint = (
    point: number[],
    type: number,
    pointProgress = 0,
    phase = 0,
  ) => {
    positions.push(point[0], point[1], point[2]);
    types.push(type);
    progress.push(pointProgress);
    phases.push(phase);
    seeds.push(random());

    if (type === 0) {
      if (random() < 0.24) colors.push(0.45, 0.95, 0.64);
      else colors.push(0.82, 0.88, 0.84);
      sizes.push(0.68 + random() * 0.78);
    } else if (type === 1) {
      colors.push(0.45, 0.95, 0.72);
      sizes.push(0.95);
    } else {
      colors.push(0.31, 0.69, 0.57);
      sizes.push(0.85);
    }
  };

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let index = 0; index < candidateCount; index++) {
    const y = 1 - ((index + 0.5) / candidateCount) * 2;
    const latitude = Math.asin(y);
    const longitude = index * goldenAngle - Math.PI;
    const u = (longitude + Math.PI) / (Math.PI * 2);
    const v = 0.5 - latitude / Math.PI;
    const x = Math.min(maskWidth - 1, Math.floor(u * maskWidth));
    const row = Math.min(maskHeight - 1, Math.floor(v * maskHeight));
    const maskIndex = (row * maskWidth + x) * 4;

    if (mask[maskIndex] > 120) {
      addPoint(
        [
          Math.cos(latitude) * Math.sin(longitude),
          Math.sin(latitude),
          Math.cos(latitude) * Math.cos(longitude),
        ],
        0,
      );
    }
  }

  routes.forEach((route, routeIndex) => {
    const start = makeVector(route.from[0], route.from[1]);
    const end = makeVector(route.to[0], route.to[1]);
    const dot = Math.max(
      -1,
      Math.min(1, start[0] * end[0] + start[1] * end[1] + start[2] * end[2]),
    );
    const angle = Math.acos(dot);
    const sinAngle = Math.sin(angle);
    const segments = 46;

    for (let segment = 0; segment <= segments; segment++) {
      const t = segment / segments;
      const left = angle < 0.001 ? 1 - t : Math.sin((1 - t) * angle) / sinAngle;
      const right = angle < 0.001 ? t : Math.sin(t * angle) / sinAngle;
      const lift = 1 + Math.sin(Math.PI * t) * 0.13;
      addPoint(
        [
          (start[0] * left + end[0] * right) * lift,
          (start[1] * left + end[1] * right) * lift,
          (start[2] * left + end[2] * right) * lift,
        ],
        1,
        t,
        routeIndex / routes.length,
      );
    }
  });

  const ringOrientations = [
    [0.36, 0.12],
    [1.02, 0.24],
    [0.77, -0.46],
  ];
  ringOrientations.forEach(([tiltX, tiltY], ringIndex) => {
    const radius = 1.13 + ringIndex * 0.045;
    const segments = 190;
    for (let segment = 0; segment < segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius * 0.42;
      const z = Math.sin(angle) * radius;
      const rotatedY = y * Math.cos(tiltX) - z * Math.sin(tiltX);
      const rotatedZ = y * Math.sin(tiltX) + z * Math.cos(tiltX);
      addPoint(
        [
          x * Math.cos(tiltY) + rotatedZ * Math.sin(tiltY),
          rotatedY,
          -x * Math.sin(tiltY) + rotatedZ * Math.cos(tiltY),
        ],
        2,
      );
    }
  });

  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    sizes: new Float32Array(sizes),
    types: new Float32Array(types),
    progress: new Float32Array(progress),
    phases: new Float32Array(phases),
    seeds: new Float32Array(seeds),
  };
}

function makeGeometry(gl: Renderer["gl"], data: GlobeData) {
  return new Geometry(gl, {
    position: { size: 3, data: data.positions },
    aColor: { size: 3, data: data.colors },
    aSize: { size: 1, data: data.sizes },
    aType: { size: 1, data: data.types },
    aProgress: { size: 1, data: data.progress },
    aPhase: { size: 1, data: data.phases },
    aSeed: { size: 1, data: data.seeds },
  });
}

const rotatePoint = (
  x: number,
  y: number,
  z: number,
  rotationX: number,
  rotationY: number,
) => {
  const xRotated = x * Math.cos(rotationY) + z * Math.sin(rotationY);
  const zRotated = -x * Math.sin(rotationY) + z * Math.cos(rotationY);
  const yTilted = y * Math.cos(rotationX) - zRotated * Math.sin(rotationX);
  const zTilted = y * Math.sin(rotationX) + zRotated * Math.cos(rotationX);
  return [xRotated, yTilted, zTilted];
};

export default function ParticleGlobe() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let disposed = false;
    let frameId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let renderer: Renderer | null = null;
    let fallbackContext: CanvasRenderingContext2D | null = null;
    let camera: Camera | null = null;
    let scene: Transform | null = null;
    let globe: Transform | null = null;
    let shell: Mesh | null = null;
    let cloud: Mesh | null = null;
    let cloudProgram: Program | null = null;
    let particleData: GlobeData | null = null;
    let landMask: ImageData | null = null;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let density = 0;
    let inViewport = true;
    let pageVisible = document.visibilityState !== "hidden";
    let reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    let dragging = false;
    let pointerX = 0;
    let pointerY = 0;
    let pointerTime = 0;
    let rotationY = 0;
    let rotationX = -0.12;
    let inertia = 0;
    let parallaxX = 0;
    let parallaxY = 0;
    let targetParallaxX = 0;
    let targetParallaxY = 0;
    let lastFrameTime = performance.now();
    const motionPreference = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );

    const stopFrame = () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
    };

    const drawFallback = (time: number) => {
      if (!fallbackContext || !particleData || width === 0 || height === 0) {
        return;
      }

      const context = fallbackContext;
      const centerX = width / 2;
      const centerY = height / 2;
      const radius = Math.min(width, height) * 0.385;
      context.clearRect(0, 0, width, height);
      context.globalCompositeOperation = "source-over";

      const halo = context.createRadialGradient(
        centerX,
        centerY,
        radius * 0.65,
        centerX,
        centerY,
        radius * 1.24,
      );
      halo.addColorStop(0, "rgba(33, 138, 82, 0.12)");
      halo.addColorStop(0.72, "rgba(33, 138, 82, 0.06)");
      halo.addColorStop(1, "rgba(33, 138, 82, 0)");
      context.fillStyle = halo;
      context.beginPath();
      context.arc(centerX, centerY, radius * 1.24, 0, Math.PI * 2);
      context.fill();

      const globeFill = context.createRadialGradient(
        centerX - radius * 0.34,
        centerY - radius * 0.4,
        radius * 0.08,
        centerX,
        centerY,
        radius,
      );
      globeFill.addColorStop(0, "rgba(12, 25, 29, 0.98)");
      globeFill.addColorStop(1, "rgba(5, 11, 15, 0.98)");
      context.fillStyle = globeFill;
      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = "rgba(140, 230, 170, 0.38)";
      context.lineWidth = 1;
      context.stroke();
      context.globalCompositeOperation = "lighter";

      const { positions, colors, sizes, types, progress, phases, seeds } =
        particleData;
      for (let index = 0; index < types.length; index++) {
        const point = rotatePoint(
          positions[index * 3],
          positions[index * 3 + 1],
          positions[index * 3 + 2],
          rotationX + parallaxY,
          rotationY + parallaxX,
        );
        const type = types[index];
        const projectedDistance = point[0] * point[0] + point[1] * point[1];
        if (type === 0 && point[2] < 0) continue;
        if (point[2] < 0 && projectedDistance < 0.98) continue;

        const perspective = 1 / Math.max(0.7, 1 - point[2] * 0.055);
        const x = centerX + point[0] * radius * perspective;
        const y = centerY - point[1] * radius * perspective;
        const facing = Math.max(0, Math.min(1, point[2] + 0.35));
        let alpha = type === 2 ? 0.18 * facing : 0.45 + facing * 0.48;

        if (type === 1) {
          const phase = (((time * 0.00012 + phases[index]) % 1) + 1) % 1;
          const distance = Math.min(
            Math.abs(progress[index] - phase),
            1 - Math.abs(progress[index] - phase),
          );
          alpha = (0.13 + Math.exp(-distance * distance * 1300) * 0.8) * facing;
        } else if (type === 0) {
          alpha *= 0.84 + 0.16 * Math.sin(time * 0.0017 + seeds[index] * 6.28);
        }

        context.fillStyle = `rgba(${Math.round(colors[index * 3] * 255)}, ${Math.round(colors[index * 3 + 1] * 255)}, ${Math.round(colors[index * 3 + 2] * 255)}, ${alpha})`;
        const pointSize = Math.max(
          0.65,
          sizes[index] * (type === 0 ? 0.9 : 0.78) * perspective,
        );
        context.fillRect(
          x - pointSize / 2,
          y - pointSize / 2,
          pointSize,
          pointSize,
        );
      }

      context.globalCompositeOperation = "source-over";
    };

    const draw = (time: number) => {
      if (renderer && camera && scene && globe && cloudProgram) {
        cloudProgram.uniforms.uTime.value = time * 0.001;
        cloudProgram.uniforms.uPixelRatio.value = pixelRatio;
        renderer.render({ scene, camera });
      } else {
        drawFallback(time);
      }
    };

    const requestFrame = () => {
      if (disposed || !inViewport || !pageVisible || frameId !== null) {
        return;
      }
      frameId = requestAnimationFrame(renderFrame);
    };

    const renderFrame = (time: number) => {
      frameId = null;
      if (disposed || !inViewport || !pageVisible) return;

      const delta = Math.min((time - lastFrameTime) / 1000, 0.05);
      lastFrameTime = time;
      if (!reducedMotion) {
        rotationY += delta * 0.12;
        parallaxX += (targetParallaxX - parallaxX) * 0.055;
        parallaxY += (targetParallaxY - parallaxY) * 0.055;
      }
      if (Math.abs(inertia) > 0.0005) {
        rotationY += inertia * delta;
        inertia *= Math.exp(-2.3 * delta);
      } else {
        inertia = 0;
      }
      if (globe) {
        globe.rotation.y = rotationY;
        globe.rotation.x = rotationX + parallaxY;
        globe.rotation.z = parallaxX * 0.2;
      }

      draw(time);
      if (!reducedMotion || dragging || inertia !== 0) requestFrame();
    };

    const resize = () => {
      if (disposed) return;
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      width = rect.width;
      height = rect.height;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      const nextDensity = width < 640 ? 8500 : 16000;

      if (nextDensity !== density && landMask) {
        density = nextDensity;
        particleData = makeGlobeData(
          landMask.data,
          landMask.width,
          landMask.height,
          nextDensity,
        );
        if (renderer && cloud) {
          const previousGeometry = cloud.geometry;
          cloud.geometry = makeGeometry(renderer.gl, particleData);
          previousGeometry.remove();
        }
      }

      if (renderer && camera) {
        renderer.dpr = pixelRatio;
        renderer.setSize(width, height);
        camera.perspective({ aspect: width / height });
      } else if (fallbackContext) {
        canvas.width = Math.round(width * pixelRatio);
        canvas.height = Math.round(height * pixelRatio);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        fallbackContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      }
      requestFrame();
    };

    const onPointerDown = (event: PointerEvent) => {
      dragging = true;
      pointerX = event.clientX;
      pointerY = event.clientY;
      pointerTime = event.timeStamp;
      inertia = 0;
      canvas.setPointerCapture(event.pointerId);
      requestFrame();
    };

    const onPointerMove = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect();
      if (dragging) {
        const deltaX = event.clientX - pointerX;
        const deltaY = event.clientY - pointerY;
        const elapsed = Math.max(
          (event.timeStamp - pointerTime) / 1000,
          1 / 120,
        );
        const rotationDelta = deltaX * 0.006;
        rotationY += rotationDelta;
        rotationX = Math.max(-0.55, Math.min(0.55, rotationX + deltaY * 0.004));
        inertia = Math.max(-2.2, Math.min(2.2, rotationDelta / elapsed));
        pointerX = event.clientX;
        pointerY = event.clientY;
        pointerTime = event.timeStamp;
      } else {
        targetParallaxX =
          ((event.clientX - bounds.left) / Math.max(bounds.width, 1) - 0.5) *
          0.16;
        targetParallaxY =
          ((event.clientY - bounds.top) / Math.max(bounds.height, 1) - 0.5) *
          0.12;
        if (reducedMotion) {
          parallaxX = targetParallaxX;
          parallaxY = targetParallaxY;
        }
      }
      requestFrame();
    };

    const onPointerUp = (event: PointerEvent) => {
      dragging = false;
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      requestFrame();
    };

    const onPointerLeave = () => {
      if (!dragging) {
        targetParallaxX = 0;
        targetParallaxY = 0;
        if (reducedMotion) {
          parallaxX = 0;
          parallaxY = 0;
        }
        requestFrame();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        rotationY += event.key === "ArrowLeft" ? -0.2 : 0.2;
        requestFrame();
      }
    };

    const onVisibilityChange = () => {
      pageVisible = document.visibilityState !== "hidden";
      if (pageVisible) {
        lastFrameTime = performance.now();
        requestFrame();
      } else {
        stopFrame();
      }
    };

    const onMotionPreferenceChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      requestFrame();
    };

    const onResizeFallback = () => resize();

    const initialize = async () => {
      const image = new Image();
      image.src = "/globe-landmask.png";
      try {
        await image.decode();
      } catch (error) {
        if (disposed) return;
        console.error(
          "Unable to load the local particle-globe land mask.",
          error,
        );
        setUnavailable(true);
        return;
      }
      if (disposed) return;

      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = image.naturalWidth;
      maskCanvas.height = image.naturalHeight;
      const maskContext = maskCanvas.getContext("2d", {
        willReadFrequently: true,
      });
      if (!maskContext) {
        console.error(
          "Unable to create a canvas context for the globe land mask.",
        );
        setUnavailable(true);
        return;
      }
      maskContext.drawImage(image, 0, 0);
      const mask = maskContext.getImageData(
        0,
        0,
        maskCanvas.width,
        maskCanvas.height,
      );
      landMask = mask;

      const initialWidth = container.getBoundingClientRect().width;
      density = initialWidth < 640 ? 8500 : 16000;
      particleData = makeGlobeData(
        mask.data,
        maskCanvas.width,
        maskCanvas.height,
        density,
      );

      const attributes: WebGLContextAttributes = {
        alpha: true,
        antialias: true,
        depth: true,
        powerPreference: "low-power",
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
        stencil: false,
      };
      const hasWebGL =
        Boolean(canvas.getContext("webgl2", attributes)) ||
        Boolean(canvas.getContext("webgl", attributes));

      if (hasWebGL) {
        try {
          renderer = new Renderer({
            canvas,
            alpha: true,
            antialias: true,
            depth: true,
            dpr: Math.min(window.devicePixelRatio || 1, 1.5),
            powerPreference: "low-power",
            premultipliedAlpha: false,
          });
          const gl = renderer.gl;
          gl.clearColor(0, 0, 0, 0);
          camera = new Camera(gl, { fov: 38, near: 0.1, far: 20 });
          camera.position.z = 3.7;
          camera.lookAt([0, 0, 0]);
          scene = new Transform();
          globe = new Transform();
          scene.addChild(globe);

          const shellProgram = new Program(gl, {
            vertex: shellVertexShader,
            fragment: shellFragmentShader,
            depthTest: true,
            depthWrite: true,
            transparent: false,
          });
          if (!gl.getProgramParameter(shellProgram.program, gl.LINK_STATUS)) {
            throw new Error(
              `Unable to link the globe shell shader: ${gl.getProgramInfoLog(shellProgram.program)}`,
            );
          }
          shell = new Mesh(gl, {
            geometry: new Sphere(gl, {
              radius: 0.988,
              widthSegments: 48,
              heightSegments: 36,
            }),
            program: shellProgram,
            mode: gl.TRIANGLES,
            frustumCulled: false,
          });
          globe.addChild(shell);

          cloudProgram = new Program(gl, {
            vertex: vertexShader,
            fragment: fragmentShader,
            uniforms: {
              uTime: { value: 0 },
              uPixelRatio: {
                value: Math.min(window.devicePixelRatio || 1, 1.5),
              },
            },
            transparent: true,
            depthTest: true,
            depthWrite: false,
          });
          if (!gl.getProgramParameter(cloudProgram.program, gl.LINK_STATUS)) {
            throw new Error(
              `Unable to link the globe particle shader: ${gl.getProgramInfoLog(cloudProgram.program)}`,
            );
          }
          cloudProgram.setBlendFunc(gl.SRC_ALPHA, gl.ONE);
          cloud = new Mesh(gl, {
            geometry: makeGeometry(gl, particleData),
            program: cloudProgram,
            mode: gl.POINTS,
            frustumCulled: false,
          });
          globe.addChild(cloud);
        } catch (error) {
          console.error(
            "Unable to initialize the WebGL particle globe.",
            error,
          );
          setUnavailable(true);
          return;
        }
      } else {
        fallbackContext = canvas.getContext("2d", { alpha: true });
        if (!fallbackContext) {
          console.error(
            "WebGL and Canvas 2D are unavailable for the particle globe.",
          );
          setUnavailable(true);
          return;
        }
      }

      setUnavailable(false);
      resize();

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(container);
      } else {
        window.addEventListener("resize", onResizeFallback);
      }
      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", onPointerUp);
      canvas.addEventListener("pointercancel", onPointerUp);
      canvas.addEventListener("pointerleave", onPointerLeave);
      canvas.addEventListener("keydown", onKeyDown);
      document.addEventListener("visibilitychange", onVisibilityChange);
      motionPreference.addEventListener("change", onMotionPreferenceChange);

      if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver(
          ([entry]) => {
            inViewport = entry.isIntersecting;
            if (inViewport) requestFrame();
            else stopFrame();
          },
          { rootMargin: "100px" },
        );
        observer.observe(container);
        resizeObserver?.observe(container);
        cleanupIntersection = () => observer.disconnect();
      }
    };

    let cleanupIntersection = () => {};
    void initialize();

    return () => {
      disposed = true;
      stopFrame();
      cleanupIntersection();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", onResizeFallback);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionPreference.removeEventListener("change", onMotionPreferenceChange);
      cloud?.geometry.remove();
      cloudProgram?.remove();
      shell?.geometry.remove();
      shell?.program.remove();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="particle-globe relative aspect-square w-full overflow-visible"
      aria-label="Interactive particle globe"
    >
      <div className="particle-globe__halo" aria-hidden="true" />
      <canvas
        ref={canvasRef}
        className="particle-globe__canvas absolute inset-0 h-full w-full"
        aria-label="Interactive particle globe. Drag or swipe to rotate, or use the left and right arrow keys."
        role="img"
        tabIndex={0}
      />
      {unavailable && (
        <p
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-white/10 bg-[#0c0d0e]/80 px-3 py-1 text-center text-xs text-[var(--white-icon)]"
          role="status"
        >
          3D globe unavailable
        </p>
      )}
    </div>
  );
}
