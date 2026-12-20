import * as THREE from 'three';
import {
  BALL_RADIUS,
  COLUMN_RADIUS,
  PLATFORM_HEIGHT,
  RING_INNER_RADIUS,
  RING_OUTER_RADIUS,
  SECTOR_ARC,
} from '../core/constants';
import { StagePalette } from '../core/types';

/**
 * Shared reusable 3D geometries & procedural textures for Helix Prism 3D.
 * 100% procedural — zero external textures, models, or CDN links.
 */
export class GeometryFactory {
  public readonly sectorGeo: THREE.ExtrudeGeometry;
  public readonly sectorRimGeo: THREE.ExtrudeGeometry;
  public readonly hazardSpikeGeo: THREE.ConeGeometry;
  public readonly finishRingGeo: THREE.CylinderGeometry;
  public readonly finishAccentRingGeo: THREE.TorusGeometry;
  public readonly shardGeo: THREE.ExtrudeGeometry;
  public readonly splashGeo: THREE.PlaneGeometry;
  public readonly rippleGeo: THREE.RingGeometry;
  public readonly sparkGeo: THREE.OctahedronGeometry;
  public readonly trailGeo: THREE.SphereGeometry;

  public readonly splashTexture: THREE.CanvasTexture;
  public readonly glowTexture: THREE.CanvasTexture;

  constructor() {
    this.sectorGeo = this.createBeveledSectorGeometry(
      RING_INNER_RADIUS,
      RING_OUTER_RADIUS,
      0.016,
      SECTOR_ARC - 0.016,
      PLATFORM_HEIGHT,
      0.045,
      0.032,
    );

    // Thin luminous outer prism bevel lip for crisp specular reading
    this.sectorRimGeo = this.createBeveledSectorGeometry(
      RING_OUTER_RADIUS - 0.08,
      RING_OUTER_RADIUS + 0.035,
      0.02,
      SECTOR_ARC - 0.02,
      0.11,
      0.015,
      0.012,
    );

    // Faceted 4-sided crystal hazard spike
    this.hazardSpikeGeo = new THREE.ConeGeometry(0.16, 0.36, 4);
    this.hazardSpikeGeo.translate(0, 0.18, 0);

    // Stage finish dais
    this.finishRingGeo = new THREE.CylinderGeometry(
      RING_OUTER_RADIUS + 0.12,
      RING_OUTER_RADIUS + 0.22,
      PLATFORM_HEIGHT * 1.15,
      24,
    );
    this.finishAccentRingGeo = new THREE.TorusGeometry(RING_OUTER_RADIUS + 0.08, 0.075, 10, 48);
    this.finishAccentRingGeo.rotateX(Math.PI / 2);

    // Tumbling 3D prism shatter shard
    this.shardGeo = this.createBeveledSectorGeometry(
      RING_INNER_RADIUS + 0.1,
      RING_OUTER_RADIUS - 0.06,
      0.035,
      SECTOR_ARC - 0.035,
      PLATFORM_HEIGHT * 0.85,
      0.03,
      0.02,
    );

    this.splashGeo = new THREE.PlaneGeometry(1.05, 1.05);
    this.splashGeo.rotateX(-Math.PI / 2);

    this.rippleGeo = new THREE.RingGeometry(0.28, 0.44, 28);
    this.rippleGeo.rotateX(-Math.PI / 2);

    this.sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
    this.trailGeo = new THREE.SphereGeometry(BALL_RADIUS * 0.78, 12, 10);

    this.splashTexture = this.createSplashTexture();
    this.glowTexture = this.createSoftGlowTexture();
  }

  /**
   * Creates a beveled extruded arc wedge aligned so local angle `alpha` maps to
   * `(r * sin(alpha), y, r * cos(alpha))` and Y spans exactly `[-totalHeight/2, +totalHeight/2]`.
   */
  private createBeveledSectorGeometry(
    innerR: number,
    outerR: number,
    alphaStart: number,
    alphaEnd: number,
    totalHeight: number,
    bevelThickness: number,
    bevelSize: number,
  ): THREE.ExtrudeGeometry {
    const shape = new THREE.Shape();
    const a0 = alphaStart - Math.PI / 2;
    const a1 = alphaEnd - Math.PI / 2;
    const segs = 10;

    shape.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    shape.lineTo(Math.cos(a0) * outerR, Math.sin(a0) * outerR);
    for (let i = 1; i <= segs; i += 1) {
      const a = a0 + ((a1 - a0) * i) / segs;
      shape.lineTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
    }
    shape.lineTo(Math.cos(a1) * innerR, Math.sin(a1) * innerR);
    for (let i = segs - 1; i >= 0; i -= 1) {
      const a = a0 + ((a1 - a0) * i) / segs;
      shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
    }
    shape.closePath();

    const coreDepth = Math.max(0.04, totalHeight - bevelThickness * 2);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: coreDepth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize,
      bevelSegments: 2,
      curveSegments: 8,
    });

    // Map 2D XY shape into XZ horizontal plane with extrusion along +Y
    geo.rotateX(-Math.PI / 2);
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      const midY = (geo.boundingBox.min.y + geo.boundingBox.max.y) * 0.5;
      geo.translate(0, -midY, 0);
    }
    geo.computeVertexNormals();
    return geo;
  }

  public createTwilightSkyTexture(palette: StagePalette): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0, palette.skyTop);
      grad.addColorStop(0.52, palette.skyMid);
      grad.addColorStop(1, palette.skyBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 512);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private createSplashTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const cx = size / 2;
      const cy = size / 2;

      // Radiant center splash bloom
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.44);
      grad.addColorStop(0, 'rgba(255, 252, 220, 0.96)');
      grad.addColorStop(0.32, 'rgba(94, 244, 255, 0.85)');
      grad.addColorStop(0.66, 'rgba(34, 211, 238, 0.35)');
      grad.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
      ctx.fill();

      // Organic paint splash droplets around perimeter
      const droplets = [
        [0, 34, 8],
        [0.7, 38, 6.5],
        [1.35, 31, 9],
        [2.05, 41, 6],
        [2.7, 35, 8.5],
        [3.4, 39, 5.5],
        [4.1, 33, 7.5],
        [4.9, 40, 6.5],
        [5.6, 32, 8],
      ];
      for (const [ang, dist, rad] of droplets) {
        const dx = cx + Math.cos(ang) * dist;
        const dy = cy + Math.sin(ang) * dist;
        ctx.fillStyle = 'rgba(165, 243, 252, 0.78)';
        ctx.beginPath();
        ctx.arc(dx, dy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private createSoftGlowTexture(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.35, 'rgba(147, 235, 255, 0.65)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Builds the central crystalline column with 12 faceted sides and glowing vertical prism ribs
   * so tower rotation speed reads instantaneously.
   */
  public buildCentralColumn(
    height: number,
    columnMat: THREE.MeshStandardMaterial,
    veinMat: THREE.MeshStandardMaterial,
  ): THREE.Group {
    const group = new THREE.Group();

    const coreGeo = new THREE.CylinderGeometry(COLUMN_RADIUS, COLUMN_RADIUS, height, 12, 1, false);
    const coreMesh = new THREE.Mesh(coreGeo, columnMat);
    group.add(coreMesh);

    // 6 sleek glowing vertical crystalline veins spaced every 60 degrees
    const veinGeo = new THREE.BoxGeometry(0.038, height, 0.038);
    for (let i = 0; i < 6; i += 1) {
      const ang = (i * Math.PI * 2) / 6;
      const vein = new THREE.Mesh(veinGeo, veinMat);
      vein.position.set(Math.sin(ang) * (COLUMN_RADIUS + 0.012), 0, Math.cos(ang) * (COLUMN_RADIUS + 0.012));
      vein.rotation.y = ang;
      group.add(vein);
    }

    return group;
  }

  /**
   * Builds the radiant golden-cyan energy orb with an orbiting prism halo and Fever flame shell.
   */
  public buildHeroOrb(): {
    root: THREE.Group;
    visual: THREE.Group;
    coreMesh: THREE.Mesh;
    coreMat: THREE.MeshStandardMaterial;
    shellMesh: THREE.Mesh;
    shellMat: THREE.MeshStandardMaterial;
    haloMesh: THREE.Mesh;
    haloMat: THREE.MeshStandardMaterial;
    feverAuraMesh: THREE.Mesh;
    feverAuraMat: THREE.MeshBasicMaterial;
    glowSprite: THREE.Sprite;
    glowSpriteMat: THREE.SpriteMaterial;
  } {
    const root = new THREE.Group();
    const visual = new THREE.Group();
    root.add(visual);

    const coreGeo = new THREE.SphereGeometry(BALL_RADIUS * 0.76, 24, 18);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xffe066,
      emissive: 0xffa200,
      emissiveIntensity: 2.15,
      roughness: 0.14,
      metalness: 0.12,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    visual.add(coreMesh);

    const shellGeo = new THREE.SphereGeometry(BALL_RADIUS, 28, 22);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0x2ef2ff,
      emissive: 0x00d9ff,
      emissiveIntensity: 0.95,
      roughness: 0.08,
      metalness: 0.3,
      transparent: true,
      opacity: 0.44,
    });
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    visual.add(shellMesh);

    const haloGeo = new THREE.TorusGeometry(BALL_RADIUS * 1.26, 0.036, 8, 32);
    const haloMat = new THREE.MeshStandardMaterial({
      color: 0xffdf5e,
      emissive: 0x00e5ff,
      emissiveIntensity: 1.55,
      roughness: 0.15,
      metalness: 0.45,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.rotation.x = Math.PI * 0.38;
    visual.add(haloMesh);

    // Soft additive bloom halo around the orb
    const glowSpriteMat = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: 0x9ef8ff,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowSprite = new THREE.Sprite(glowSpriteMat);
    glowSprite.scale.set(BALL_RADIUS * 4.4, BALL_RADIUS * 4.4, 1);
    visual.add(glowSprite);

    // Blazing fiery Fever Smash aura shell (visible when feverActive === true)
    const feverAuraGeo = new THREE.SphereGeometry(BALL_RADIUS * 1.58, 20, 16);
    const feverAuraMat = new THREE.MeshBasicMaterial({
      color: 0xff6b1a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const feverAuraMesh = new THREE.Mesh(feverAuraGeo, feverAuraMat);
    visual.add(feverAuraMesh);

    return {
      root,
      visual,
      coreMesh,
      coreMat,
      shellMesh,
      shellMat,
      haloMesh,
      haloMat,
      feverAuraMesh,
      feverAuraMat,
      glowSprite,
      glowSpriteMat,
    };
  }
}
