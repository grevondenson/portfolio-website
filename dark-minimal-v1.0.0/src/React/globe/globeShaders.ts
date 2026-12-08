export const shellVertexShader = `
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

export const shellFragmentShader = `
  precision highp float;

  varying vec3 vNormal;
  varying vec3 vViewPosition;

  void main() {
    float facing = max(dot(normalize(vNormal), normalize(-vViewPosition)), 0.0);
    float rim = pow(1.0 - facing, 3.0);
    float softHorizon = pow(1.0 - facing, 1.6);

    vec3 oceanCore = vec3(0.018, 0.025, 0.032);
    vec3 midShade = vec3(0.032, 0.055, 0.068);
    vec3 rimGlow = vec3(0.42, 0.78, 0.56);

    vec3 color = mix(oceanCore, midShade, softHorizon * 0.55) + rimGlow * rim * 0.58;
    gl_FragColor = vec4(color, 1.0);
  }
`;

export const atmosphereVertexShader = `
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

export const atmosphereFragmentShader = `
  precision highp float;

  varying vec3 vNormal;
  varying vec3 vViewPosition;

  void main() {
    float viewDot = dot(normalize(-vNormal), normalize(-vViewPosition));
    float intensity = pow(clamp(viewDot / 0.42, 0.0, 1.0), 2.4);
    vec3 glowColor = vec3(0.36, 0.72, 0.50);
    gl_FragColor = vec4(glowColor, intensity * 0.42);
  }
`;

export const particleVertexShader = `
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;

  attribute vec3 position;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aType;
  attribute float aPhase;
  attribute float aSeed;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vFacing;
  varying float vType;
  varying float vPhase;
  varying float vSeed;

  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 viewNormal = normalize((modelViewMatrix * vec4(normalize(position), 0.0)).xyz);
    vFacing = dot(viewNormal, normalize(-viewPosition.xyz));
    vColor = aColor;
    vType = aType;
    vPhase = aPhase;
    vSeed = aSeed;

    float depth = max(1.0, -viewPosition.z);
    float size = aSize;
    if (aType > 0.5 && aType < 1.5) {
      size += 0.65 * (0.5 + 0.5 * sin(uTime * 2.4 + aPhase * 6.283));
    }

    gl_PointSize = clamp(size * uPixelRatio * (8.6 / depth), 1.35 * uPixelRatio, 7.5 * uPixelRatio);
    gl_Position = projectionMatrix * viewPosition;
  }
`;

export const particleFragmentShader = `
  precision highp float;

  uniform float uTime;

  varying vec3 vColor;
  varying float vFacing;
  varying float vType;
  varying float vPhase;
  varying float vSeed;

  void main() {
    // Discard back-facing surface particles; satellites (type 2) wrap around the sphere via depthTest
    if (vType < 1.5 && vFacing < -0.02) discard;

    float dist = length(gl_PointCoord - 0.5);
    if (dist > 0.5) discard;

    float disc = 1.0 - smoothstep(0.26, 0.5, dist);
    float halo = exp(-dist * 7.0) * 0.22;
    float twinkle = 0.84 + 0.16 * sin(uTime * 1.6 + vSeed * 6.283);

    float alpha = 1.0;
    vec3 color = vColor;

    if (vType < 0.5) {
      float horizon = smoothstep(-0.02, 0.58, vFacing);
      alpha = (0.34 + 0.62 * horizon) * twinkle;
    } else if (vType < 1.5) {
      float horizon = smoothstep(0.0, 0.35, vFacing);
      float pulse = 0.72 + 0.28 * sin(uTime * 2.4 + vPhase * 6.283);
      alpha = horizon * pulse;
      color *= 1.25;
    } else {
      alpha = 0.68;
    }

    gl_FragColor = vec4(color, alpha * (disc + halo));
  }
`;

export const lineVertexShader = `
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;

  attribute vec3 position;
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aProgress;
  attribute float aPhase;
  attribute float aIsRoute;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vProgress;
  varying float vPhase;
  varying float vIsRoute;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vProgress = aProgress;
    vPhase = aPhase;
    vIsRoute = aIsRoute;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const lineFragmentShader = `
  precision highp float;

  uniform float uTime;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vProgress;
  varying float vPhase;
  varying float vIsRoute;

  void main() {
    float alpha = vAlpha;
    vec3 color = vColor;

    if (vIsRoute > 0.5) {
      float traveler = fract(uTime * 0.22 + vPhase);
      float delta = abs(vProgress - traveler);
      float pulse = exp(-delta * delta * 95.0);
      alpha = vAlpha + pulse * 0.72;
      color = mix(vColor, vec3(0.88, 1.0, 0.72), pulse * 0.75);
    }

    gl_FragColor = vec4(color, alpha);
  }
`;
