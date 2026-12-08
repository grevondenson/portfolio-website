export type Route = {
  from: [number, number];
  to: [number, number];
  accent?: boolean;
};

export type ParticleArrays = {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  types: Float32Array;
  phases: Float32Array;
  seeds: Float32Array;
};

export type LineArrays = {
  positions: Float32Array;
  colors: Float32Array;
  alphas: Float32Array;
  progress: Float32Array;
  phases: Float32Array;
  isRoute: Float32Array;
};

export type GlobeSceneData = {
  particles: ParticleArrays;
  lines: LineArrays;
};

// Primary hub: Nairobi, Kenya (-1.29, 36.82) connected to global tech hubs
export const GLOBE_ROUTES: Route[] = [
  { from: [-1.29, 36.82], to: [51.51, -0.13], accent: true }, // Nairobi -> London
  { from: [-1.29, 36.82], to: [40.71, -74.01], accent: true }, // Nairobi -> New York
  { from: [-1.29, 36.82], to: [25.2, 55.27] }, // Nairobi -> Dubai
  { from: [-1.29, 36.82], to: [12.97, 77.59], accent: true }, // Nairobi -> Bangalore
  { from: [-1.29, 36.82], to: [1.35, 103.82] }, // Nairobi -> Singapore
  { from: [-1.29, 36.82], to: [-26.2, 28.05] }, // Nairobi -> Johannesburg
  { from: [51.51, -0.13], to: [40.71, -74.01] }, // London -> New York
  { from: [50.11, 8.68], to: [35.68, 139.65] }, // Frankfurt -> Tokyo
  { from: [1.35, 103.82], to: [35.68, 139.65] }, // Singapore -> Tokyo
  { from: [35.68, 139.65], to: [-33.87, 151.21] }, // Tokyo -> Sydney
  { from: [40.71, -74.01], to: [-23.55, -46.63] }, // New York -> Sao Paulo
  { from: [37.77, -122.42], to: [35.68, 139.65] }, // San Francisco -> Tokyo
];

const HUB_LOCATIONS: Array<{ coords: [number, number]; primary?: boolean }> = [
  { coords: [-1.29, 36.82], primary: true },
  { coords: [51.51, -0.13] },
  { coords: [40.71, -74.01] },
  { coords: [25.2, 55.27] },
  { coords: [12.97, 77.59] },
  { coords: [1.35, 103.82] },
  { coords: [35.68, 139.65] },
  { coords: [-33.87, 151.21] },
  { coords: [-23.55, -46.63] },
  { coords: [37.77, -122.42] },
];

export function latLonToVec3(
  latitude: number,
  longitude: number,
  radius = 1,
): [number, number, number] {
  const lat = (latitude * Math.PI) / 180;
  const lon = (longitude * Math.PI) / 180;
  const cosLat = Math.cos(lat);

  return [
    cosLat * Math.sin(lon) * radius,
    Math.sin(lat) * radius,
    cosLat * Math.cos(lon) * radius,
  ];
}

function createPrng(initialSeed = 8147) {
  let seed = initialSeed;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

export function buildGlobeSceneData(
  mask: Uint8ClampedArray,
  maskWidth: number,
  maskHeight: number,
  candidateCount: number,
): GlobeSceneData {
  const pPositions: number[] = [];
  const pColors: number[] = [];
  const pSizes: number[] = [];
  const pTypes: number[] = [];
  const pPhases: number[] = [];
  const pSeeds: number[] = [];

  const lPositions: number[] = [];
  const lColors: number[] = [];
  const lAlphas: number[] = [];
  const lProgress: number[] = [];
  const lPhases: number[] = [];
  const lIsRoute: number[] = [];

  const random = createPrng(8147);

  const pushParticle = (
    point: [number, number, number],
    type: number,
    color: [number, number, number],
    size: number,
    phase = 0,
  ) => {
    pPositions.push(point[0], point[1], point[2]);
    pColors.push(color[0], color[1], color[2]);
    pSizes.push(size);
    pTypes.push(type);
    pPhases.push(phase);
    pSeeds.push(random());
  };

  // 1. Landmass particles placed via wrapped Fibonacci sphere sampling
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const twoPi = Math.PI * 2;

  for (let index = 0; index < candidateCount; index++) {
    const y = 1 - ((index + 0.5) / candidateCount) * 2;
    const latitude = Math.asin(y);
    const wrappedAngle = (index * goldenAngle) % twoPi;
    const longitude = wrappedAngle - Math.PI;
    const u = wrappedAngle / twoPi;
    const v = 0.5 - latitude / Math.PI;

    const x = Math.min(maskWidth - 1, Math.max(0, Math.floor(u * maskWidth)));
    const row = Math.min(
      maskHeight - 1,
      Math.max(0, Math.floor(v * maskHeight)),
    );
    const maskIndex = (row * maskWidth + x) * 4;

    if (mask[maskIndex] > 120) {
      const cosLat = Math.cos(latitude);
      const roll = random();
      let color: [number, number, number];
      if (roll < 0.14) {
        // Theme accent green (--sec #a5e65a) highlights
        color = [0.65, 0.94, 0.42];
      } else if (roll < 0.34) {
        // Cool silver-mint tint
        color = [0.76, 0.91, 0.85];
      } else {
        // Crisp bright white-silver continent dots
        color = [0.92, 0.95, 0.94];
      }

      pushParticle(
        [
          cosLat * Math.sin(longitude),
          Math.sin(latitude),
          cosLat * Math.cos(longitude),
        ],
        0,
        color,
        0.72 + random() * 0.56,
      );
    }
  }

  // 2. City / Hub glowing beacons (type 1)
  HUB_LOCATIONS.forEach((hub, index) => {
    const pos = latLonToVec3(hub.coords[0], hub.coords[1], 1.008);
    pushParticle(
      pos,
      1,
      hub.primary ? [0.72, 1.0, 0.45] : [0.85, 0.98, 0.88],
      hub.primary ? 2.4 : 1.5,
      index / HUB_LOCATIONS.length,
    );
  });

  // 3. Great-circle route arcs (continuous GL_LINES segments + traveling pulse)
  GLOBE_ROUTES.forEach((route, routeIndex) => {
    const start = latLonToVec3(route.from[0], route.from[1]);
    const end = latLonToVec3(route.to[0], route.to[1]);
    const dot = Math.max(
      -1,
      Math.min(1, start[0] * end[0] + start[1] * end[1] + start[2] * end[2]),
    );
    const angle = Math.acos(dot);
    const sinAngle = Math.sin(angle);
    const segments = 56;
    const arcLift = 0.12 + (angle / Math.PI) * 0.16;
    const phase = routeIndex / GLOBE_ROUTES.length;
    const arcColor: [number, number, number] = route.accent
      ? [0.66, 0.94, 0.44]
      : [0.65, 0.84, 0.78];

    const arcPoints: [number, number, number][] = [];
    for (let segment = 0; segment <= segments; segment++) {
      const t = segment / segments;
      const left =
        angle < 0.001 ? 1 - t : Math.sin((1 - t) * angle) / sinAngle;
      const right = angle < 0.001 ? t : Math.sin(t * angle) / sinAngle;
      const lift = 1.003 + Math.sin(Math.PI * t) * arcLift;
      arcPoints.push([
        (start[0] * left + end[0] * right) * lift,
        (start[1] * left + end[1] * right) * lift,
        (start[2] * left + end[2] * right) * lift,
      ]);
    }

    for (let segment = 0; segment < segments; segment++) {
      const a = arcPoints[segment];
      const b = arcPoints[segment + 1];
      const tA = segment / segments;
      const tB = (segment + 1) / segments;

      lPositions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      lColors.push(
        arcColor[0],
        arcColor[1],
        arcColor[2],
        arcColor[0],
        arcColor[1],
        arcColor[2],
      );
      lAlphas.push(0.24, 0.24);
      lProgress.push(tA, tB);
      lPhases.push(phase, phase);
      lIsRoute.push(1, 1);
    }
  });

  // 4. Crisp tilted orbital rings wrapping around the globe
  const ringSpecs = [
    { radius: 1.15, tiltX: 0.42, tiltY: 0.22, alpha: 0.22, color: [0.76, 0.84, 0.86] },
    { radius: 1.21, tiltX: 1.08, tiltY: -0.35, alpha: 0.18, color: [0.58, 0.86, 0.66] },
    { radius: 1.27, tiltX: -0.68, tiltY: 0.52, alpha: 0.14, color: [0.78, 0.84, 0.88] },
  ];

  ringSpecs.forEach(({ radius, tiltX, tiltY, alpha, color }, ringIndex) => {
    const segments = 180;
    const cosX = Math.cos(tiltX);
    const sinX = Math.sin(tiltX);
    const cosY = Math.cos(tiltY);
    const sinY = Math.sin(tiltY);

    const ringPoint = (angle: number): [number, number, number] => {
      const x = Math.cos(angle) * radius;
      const y = 0;
      const z = Math.sin(angle) * radius;
      const ry = y * cosX - z * sinX;
      const rz = y * sinX + z * cosX;
      return [x * cosY + rz * sinY, ry, -x * sinY + rz * cosY];
    };

    for (let segment = 0; segment < segments; segment++) {
      const a0 = (segment / segments) * twoPi;
      const a1 = ((segment + 1) / segments) * twoPi;
      const p0 = ringPoint(a0);
      const p1 = ringPoint(a1);

      lPositions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
      lColors.push(color[0], color[1], color[2], color[0], color[1], color[2]);
      lAlphas.push(alpha, alpha);
      lProgress.push(segment / segments, (segment + 1) / segments);
      lPhases.push(ringIndex * 0.33, ringIndex * 0.33);
      lIsRoute.push(0, 0);

      // Add a couple of subtle satellite nodes along the orbital rings (type 2)
      if (segment % 60 === ringIndex * 17) {
        pushParticle(p0, 2, [0.85, 0.98, 0.78], 1.15, segment / segments);
      }
    }
  });

  return {
    particles: {
      positions: new Float32Array(pPositions),
      colors: new Float32Array(pColors),
      sizes: new Float32Array(pSizes),
      types: new Float32Array(pTypes),
      phases: new Float32Array(pPhases),
      seeds: new Float32Array(pSeeds),
    },
    lines: {
      positions: new Float32Array(lPositions),
      colors: new Float32Array(lColors),
      alphas: new Float32Array(lAlphas),
      progress: new Float32Array(lProgress),
      phases: new Float32Array(lPhases),
      isRoute: new Float32Array(lIsRoute),
    },
  };
}

export function rotatePointYX(
  x: number,
  y: number,
  z: number,
  tiltX: number,
  spinY: number,
): [number, number, number] {
  const xSpin = x * Math.cos(spinY) + z * Math.sin(spinY);
  const zSpin = -x * Math.sin(spinY) + z * Math.cos(spinY);
  const yTilt = y * Math.cos(tiltX) - zSpin * Math.sin(tiltX);
  const zTilt = y * Math.sin(tiltX) + zSpin * Math.cos(tiltX);
  return [xSpin, yTilt, zTilt];
}
