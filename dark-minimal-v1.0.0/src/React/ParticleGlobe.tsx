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
import {
  buildGlobeSceneData,
  rotatePointYX,
  type GlobeSceneData,
  type LineArrays,
  type ParticleArrays,
} from "./globe/globeData";
import {
  atmosphereFragmentShader,
  atmosphereVertexShader,
  lineFragmentShader,
  lineVertexShader,
  particleFragmentShader,
  particleVertexShader,
  shellFragmentShader,
  shellVertexShader,
} from "./globe/globeShaders";

function createParticleGeometry(gl: Renderer["gl"], data: ParticleArrays) {
  return new Geometry(gl, {
    position: { size: 3, data: data.positions },
    aColor: { size: 3, data: data.colors },
    aSize: { size: 1, data: data.sizes },
    aType: { size: 1, data: data.types },
    aPhase: { size: 1, data: data.phases },
    aSeed: { size: 1, data: data.seeds },
  });
}

function createLineGeometry(gl: Renderer["gl"], data: LineArrays) {
  return new Geometry(gl, {
    position: { size: 3, data: data.positions },
    aColor: { size: 3, data: data.colors },
    aAlpha: { size: 1, data: data.alphas },
    aProgress: { size: 1, data: data.progress },
    aPhase: { size: 1, data: data.phases },
    aIsRoute: { size: 1, data: data.isRoute },
  });
}

function supportsWebGL(): boolean {
  try {
    const probe = document.createElement("canvas");
    return Boolean(
      probe.getContext("webgl2") ||
        probe.getContext("webgl") ||
        probe.getContext("experimental-webgl"),
    );
  } catch {
    return false;
  }
}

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
    let tiltGroup: Transform | null = null;
    let spinGroup: Transform | null = null;
    let shell: Mesh | null = null;
    let atmosphere: Mesh | null = null;
    let cloud: Mesh | null = null;
    let linesMesh: Mesh | null = null;
    let cloudProgram: Program | null = null;
    let lineProgram: Program | null = null;
    let globeData: GlobeSceneData | null = null;
    let landMask: ImageData | null = null;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let density = 0;
    let inViewport = true;
    let pageVisible = document.visibilityState !== "hidden";
    const motionPreference = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let reducedMotion = motionPreference.matches;

    let dragging = false;
    let pointerX = 0;
    let pointerY = 0;
    let pointerTime = 0;
    // Start centered on Africa/Europe/Middle East/Asia with a gentle northern tilt
    let rotationY = -0.95;
    let rotationX = 0.28;
    let inertia = 0;
    let parallaxX = 0;
    let parallaxY = 0;
    let targetParallaxX = 0;
    let targetParallaxY = 0;
    let lastFrameTime = performance.now();

    const stopFrame = () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
    };

    const drawFallback = (time: number) => {
      if (!fallbackContext || !globeData || width === 0 || height === 0) {
        return;
      }

      const context = fallbackContext;
      const centerX = width / 2;
      const centerY = height / 2;
      const radius = Math.min(width, height) * 0.34;
      const activeTiltX = rotationX + parallaxY;
      const activeSpinY = rotationY + parallaxX * 0.4;

      context.clearRect(0, 0, width, height);
      context.globalCompositeOperation = "source-over";

      const halo = context.createRadialGradient(
        centerX,
        centerY,
        radius * 0.72,
        centerX,
        centerY,
        radius * 1.25,
      );
      halo.addColorStop(0, "rgba(64, 158, 102, 0.14)");
      halo.addColorStop(0.7, "rgba(64, 158, 102, 0.05)");
      halo.addColorStop(1, "rgba(64, 158, 102, 0)");
      context.fillStyle = halo;
      context.beginPath();
      context.arc(centerX, centerY, radius * 1.25, 0, Math.PI * 2);
      context.fill();

      const globeFill = context.createRadialGradient(
        centerX - radius * 0.3,
        centerY - radius * 0.35,
        radius * 0.1,
        centerX,
        centerY,
        radius,
      );
      globeFill.addColorStop(0, "rgba(12, 22, 26, 0.98)");
      globeFill.addColorStop(1, "rgba(5, 9, 13, 0.98)");
      context.fillStyle = globeFill;
      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = "rgba(110, 210, 148, 0.42)";
      context.lineWidth = 1.25;
      context.stroke();

      // Draw orbital rings and route arcs behind & in front of the sphere
      const { lines, particles } = globeData;
      const segCount = lines.positions.length / 6;
      context.lineCap = "round";

      for (let i = 0; i < segCount; i++) {
        const idx0 = i * 6;
        const idx1 = idx0 + 3;
        const p0 = rotatePointYX(
          lines.positions[idx0],
          lines.positions[idx0 + 1],
          lines.positions[idx0 + 2],
          activeTiltX,
          activeSpinY,
        );
        const p1 = rotatePointYX(
          lines.positions[idx1],
          lines.positions[idx1 + 1],
          lines.positions[idx1 + 2],
          activeTiltX,
          activeSpinY,
        );

        const midZ = (p0[2] + p1[2]) * 0.5;
        const midX = (p0[0] + p1[0]) * 0.5;
        const midY = (p0[1] + p1[1]) * 0.5;
        if (midZ < 0 && midX * midX + midY * midY < 0.98) continue;

        const vIdx = i * 2;
        let alpha = lines.alphas[vIdx];
        if (lines.isRoute[vIdx] > 0.5) {
          const traveler = (((time * 0.00022 + lines.phases[vIdx]) % 1) + 1) % 1;
          const delta = Math.abs(lines.progress[vIdx] - traveler);
          alpha += Math.exp(-delta * delta * 95) * 0.72;
        }

        const cIdx = i * 6;
        context.strokeStyle = `rgba(${Math.round(lines.colors[cIdx] * 255)}, ${Math.round(lines.colors[cIdx + 1] * 255)}, ${Math.round(lines.colors[cIdx + 2] * 255)}, ${Math.min(1, alpha)})`;
        context.lineWidth = lines.isRoute[vIdx] > 0.5 ? 1.15 : 0.85;
        context.beginPath();
        context.moveTo(centerX + p0[0] * radius, centerY - p0[1] * radius);
        context.lineTo(centerX + p1[0] * radius, centerY - p1[1] * radius);
        context.stroke();
      }

      context.globalCompositeOperation = "lighter";
      const { positions, colors, sizes, types, seeds } = particles;
      for (let index = 0; index < types.length; index++) {
        const point = rotatePointYX(
          positions[index * 3],
          positions[index * 3 + 1],
          positions[index * 3 + 2],
          activeTiltX,
          activeSpinY,
        );
        const type = types[index];
        const projectedDistance = point[0] * point[0] + point[1] * point[1];
        if (type < 2 && point[2] < -0.02) continue;
        if (point[2] < 0 && projectedDistance < 0.98) continue;

        const perspective = 1 / Math.max(0.7, 1 - point[2] * 0.06);
        const x = centerX + point[0] * radius * perspective;
        const y = centerY - point[1] * radius * perspective;
        const facing = Math.max(0, Math.min(1, point[2] + 0.35));
        let alpha = type === 2 ? 0.65 : 0.35 + facing * 0.62;
        if (type === 0) {
          alpha *= 0.84 + 0.16 * Math.sin(time * 0.0016 + seeds[index] * 6.28);
        }

        context.fillStyle = `rgba(${Math.round(colors[index * 3] * 255)}, ${Math.round(colors[index * 3 + 1] * 255)}, ${Math.round(colors[index * 3 + 2] * 255)}, ${alpha})`;
        const pointSize = Math.max(
          0.9,
          sizes[index] * (type === 1 ? 1.45 : 1.05) * perspective,
        );
        context.beginPath();
        context.arc(x, y, pointSize, 0, Math.PI * 2);
        context.fill();
      }

      context.globalCompositeOperation = "source-over";
    };

    const draw = (time: number) => {
      if (renderer && camera && scene && cloudProgram && lineProgram) {
        const seconds = time * 0.001;
        cloudProgram.uniforms.uTime.value = seconds;
        cloudProgram.uniforms.uPixelRatio.value = pixelRatio;
        lineProgram.uniforms.uTime.value = seconds;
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

    const syncTransform = () => {
      if (tiltGroup && spinGroup) {
        tiltGroup.rotation.x = rotationX + parallaxY;
        tiltGroup.rotation.y = parallaxX * 0.45;
        tiltGroup.rotation.z = 0.06;
        spinGroup.rotation.y = rotationY;
      }
    };

    const renderFrame = (time: number) => {
      frameId = null;
      if (disposed || !inViewport || !pageVisible) return;

      const delta = Math.min((time - lastFrameTime) / 1000, 0.05);
      lastFrameTime = time;

      if (!reducedMotion && !dragging) {
        rotationY += delta * 0.1;
      }
      if (!reducedMotion) {
        parallaxX += (targetParallaxX - parallaxX) * 0.06;
        parallaxY += (targetParallaxY - parallaxY) * 0.06;
      }
      if (!dragging && Math.abs(inertia) > 0.0005) {
        rotationY += inertia * delta;
        inertia *= Math.exp(-2.4 * delta);
      } else if (!dragging) {
        inertia = 0;
      }

      syncTransform();
      draw(time);
      if (!reducedMotion || dragging || inertia !== 0) requestFrame();
    };

    const resize = () => {
      if (disposed) return;
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const nextPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      if (
        rect.width === width &&
        rect.height === height &&
        nextPixelRatio === pixelRatio
      ) {
        return;
      }
      width = rect.width;
      height = rect.height;
      pixelRatio = nextPixelRatio;
      const nextDensity = width < 640 ? 18000 : 34000;

      if (nextDensity !== density && landMask) {
        density = nextDensity;
        globeData = buildGlobeSceneData(
          landMask.data,
          landMask.width,
          landMask.height,
          nextDensity,
        );
        if (renderer && cloud && linesMesh) {
          const prevCloudGeo = cloud.geometry;
          cloud.geometry = createParticleGeometry(
            renderer.gl,
            globeData.particles,
          );
          prevCloudGeo.remove();

          const prevLineGeo = linesMesh.geometry;
          linesMesh.geometry = createLineGeometry(renderer.gl, globeData.lines);
          prevLineGeo.remove();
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
      syncTransform();
      draw(performance.now());
      if (!reducedMotion || dragging || inertia !== 0) requestFrame();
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
        rotationX = Math.max(-0.65, Math.min(0.75, rotationX + deltaY * 0.0045));
        inertia = Math.max(-2.4, Math.min(2.4, rotationDelta / elapsed));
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
      } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        rotationX = Math.max(
          -0.65,
          Math.min(0.75, rotationX + (event.key === "ArrowUp" ? -0.1 : 0.1)),
        );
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

    let cleanupIntersection = () => {};

    const initialize = async () => {
      const basePrefix = import.meta.env.BASE_URL.replace(/\/$/, "");
      const image = new Image();
      image.src = `${basePrefix}/globe-landmask.png`;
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

      const initialWidth = container.getBoundingClientRect().width || 512;
      density = initialWidth < 640 ? 18000 : 34000;
      globeData = buildGlobeSceneData(
        mask.data,
        maskCanvas.width,
        maskCanvas.height,
        density,
      );

      if (supportsWebGL()) {
        try {
          const initialDpr = Math.min(window.devicePixelRatio || 1, 2);
          renderer = new Renderer({
            canvas,
            alpha: true,
            antialias: true,
            depth: true,
            dpr: initialDpr,
            powerPreference: "low-power",
            premultipliedAlpha: false,
          });
          const gl = renderer.gl;
          if (!gl) {
            throw new Error("WebGL context creation returned null.");
          }
          gl.clearColor(0, 0, 0, 0);

          camera = new Camera(gl, { fov: 38, near: 0.1, far: 25 });
          camera.position.z = 4.25;
          camera.lookAt([0, 0, 0]);

          scene = new Transform();
          tiltGroup = new Transform();
          spinGroup = new Transform();
          tiltGroup.addChild(spinGroup);
          scene.addChild(tiltGroup);

          const shellProgram = new Program(gl, {
            vertex: shellVertexShader,
            fragment: shellFragmentShader,
            depthTest: true,
            depthWrite: true,
            transparent: false,
          });
          if (!gl.getProgramParameter(shellProgram.program, gl.LINK_STATUS)) {
            throw new Error(
              `Unable to link globe shell shader: ${gl.getProgramInfoLog(shellProgram.program)}`,
            );
          }
          shell = new Mesh(gl, {
            geometry: new Sphere(gl, {
              radius: 0.988,
              widthSegments: 56,
              heightSegments: 40,
            }),
            program: shellProgram,
            mode: gl.TRIANGLES,
            frustumCulled: false,
          });
          spinGroup.addChild(shell);

          const atmosphereProgram = new Program(gl, {
            vertex: atmosphereVertexShader,
            fragment: atmosphereFragmentShader,
            cullFace: gl.FRONT,
            depthTest: true,
            depthWrite: false,
            transparent: true,
          });
          if (
            !gl.getProgramParameter(atmosphereProgram.program, gl.LINK_STATUS)
          ) {
            throw new Error(
              `Unable to link atmosphere shader: ${gl.getProgramInfoLog(atmosphereProgram.program)}`,
            );
          }
          atmosphereProgram.setBlendFunc(gl.SRC_ALPHA, gl.ONE);
          atmosphere = new Mesh(gl, {
            geometry: new Sphere(gl, {
              radius: 1.075,
              widthSegments: 48,
              heightSegments: 36,
            }),
            program: atmosphereProgram,
            mode: gl.TRIANGLES,
            frustumCulled: false,
          });
          spinGroup.addChild(atmosphere);

          lineProgram = new Program(gl, {
            vertex: lineVertexShader,
            fragment: lineFragmentShader,
            uniforms: {
              uTime: { value: 0 },
            },
            transparent: true,
            depthTest: true,
            depthWrite: false,
          });
          if (!gl.getProgramParameter(lineProgram.program, gl.LINK_STATUS)) {
            throw new Error(
              `Unable to link globe line shader: ${gl.getProgramInfoLog(lineProgram.program)}`,
            );
          }
          lineProgram.setBlendFunc(gl.SRC_ALPHA, gl.ONE);
          linesMesh = new Mesh(gl, {
            geometry: createLineGeometry(gl, globeData.lines),
            program: lineProgram,
            mode: gl.LINES,
            frustumCulled: false,
          });
          spinGroup.addChild(linesMesh);

          cloudProgram = new Program(gl, {
            vertex: particleVertexShader,
            fragment: particleFragmentShader,
            uniforms: {
              uTime: { value: 0 },
              uPixelRatio: { value: initialDpr },
            },
            transparent: true,
            depthTest: true,
            depthWrite: false,
          });
          if (!gl.getProgramParameter(cloudProgram.program, gl.LINK_STATUS)) {
            throw new Error(
              `Unable to link globe particle shader: ${gl.getProgramInfoLog(cloudProgram.program)}`,
            );
          }
          cloudProgram.setBlendFunc(gl.SRC_ALPHA, gl.ONE);
          cloud = new Mesh(gl, {
            geometry: createParticleGeometry(gl, globeData.particles),
            program: cloudProgram,
            mode: gl.POINTS,
            frustumCulled: false,
          });
          spinGroup.addChild(cloud);
        } catch (error) {
          console.warn(
            "WebGL unavailable for particle globe; falling back to Canvas 2D.",
            error,
          );
          renderer = null;
          camera = null;
          scene = null;
          tiltGroup = null;
          spinGroup = null;
          shell = null;
          atmosphere = null;
          cloud = null;
          linesMesh = null;
          cloudProgram = null;
          lineProgram = null;
          fallbackContext = canvas.getContext("2d", { alpha: true });
        }
      } else {
        fallbackContext = canvas.getContext("2d", { alpha: true });
      }

      if (!renderer && !fallbackContext) {
        console.error(
          "WebGL and Canvas 2D are unavailable for the particle globe.",
        );
        setUnavailable(true);
        return;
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
            if (inViewport) {
              lastFrameTime = performance.now();
              requestFrame();
            } else {
              stopFrame();
            }
          },
          { rootMargin: "100px" },
        );
        observer.observe(container);
        cleanupIntersection = () => observer.disconnect();
      }
    };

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
      linesMesh?.geometry.remove();
      lineProgram?.remove();
      atmosphere?.geometry.remove();
      atmosphere?.program.remove();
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
        aria-label="Interactive particle globe. Drag or swipe to rotate, or use arrow keys."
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
