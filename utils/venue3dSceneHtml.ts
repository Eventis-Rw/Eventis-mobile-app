import { VENUE_3D_BUILDINGS_JS } from "@/utils/venue3dBuildingsHtml";
import type { Venue3DSceneSnapshot } from "@/utils/venue3dProtocol";
import { VENUE_3D_SCENERY_JS } from "@/utils/venue3dSceneryHtml";

/**
 * Generates a self-contained HTML5 document hosting the Eventis Interactive 3D Venue Visualizer.
 *
 * - Primary engine: Three.js WebGL concert scene (stage, LED screens, beams, instanced chairs and
 *   crowd, optional decorative stands), section fly-in, eye-level seat view and raycast selection.
 *   The engine source is passed in and inlined, so the scene never needs the network.
 * - Fallback: a small canvas perspective engine for devices without WebGL, with the same picking
 *   protocol but no seat view.
 */
export function buildVenue3DSceneHtml(
  initialSnapshot: Venue3DSceneSnapshot,
  engineSource: string,
): string {
  const safeInitialJson = JSON.stringify(initialSnapshot)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: #08080b; font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; touch-action: none; }
  #root { position: relative; width: 100%; height: 100%; }
  canvas { display: block; width: 100%; height: 100%; }
  #vignette { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 55%, rgba(4,2,12,0.55) 100%); }
  #prices { position: absolute; left: 8px; bottom: 8px; padding: 5px 7px; border-radius: 9px; background: rgba(9,8,16,0.72); color: #fff; font-size: 9px; line-height: 13px; pointer-events: none; transition: opacity 0.3s; opacity: 0; }
  #prices b { display: block; font-size: 7px; letter-spacing: 0.6px; color: rgba(255,255,255,0.6); }
  #prices div { display: flex; align-items: center; gap: 5px; white-space: nowrap; }
  #prices i { width: 8px; height: 8px; border-radius: 3px; }
</style>
</head>
<body>
<div id="root">
  <canvas id="sceneCanvas"></canvas>
  <div id="vignette"></div>
  <div id="prices"></div>
</div>
<script>${engineSource}</script>
<script>${VENUE_3D_SCENERY_JS}${VENUE_3D_BUILDINGS_JS}</script>
<script>
(function () {
  var INITIAL_SNAPSHOT = ${safeInitialJson};
  var currentSnapshot = INITIAL_SNAPSHOT;
  var activeEngine = null;

  function emitToHost(msg) {
    var payload = JSON.stringify(msg);
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(payload);
    } else if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, "*");
    }
  }

  function handleHostMessage(raw) {
    try {
      var msg = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!msg || !msg.type) return;
      if (msg.type === "SYNC_LAYOUT" && msg.payload) {
        currentSnapshot = msg.payload;
        if (activeEngine && activeEngine.syncLayout) activeEngine.syncLayout(currentSnapshot);
      } else if (msg.type === "SET_CAMERA" && msg.payload) {
        if (activeEngine && activeEngine.setCamera) {
          activeEngine.setCamera(msg.payload.preset, msg.payload.targetItemId || null);
        }
      } else if (msg.type === "SET_LIGHTING" && msg.payload) {
        currentSnapshot.lightingMood = msg.payload.mood;
        if (activeEngine && activeEngine.setLighting) activeEngine.setLighting(msg.payload.mood);
      } else if (msg.type === "SET_FOCUS" && msg.payload) {
        if (activeEngine && activeEngine.setFocus) activeEngine.setFocus(msg.payload);
      }
    } catch (e) {}
  }

  window.__EVENTIS_3D_RECEIVE = handleHostMessage;
  window.addEventListener("message", function (ev) { handleHostMessage(ev.data); });
  document.addEventListener("message", function (ev) { handleHostMessage(ev.data); });

  // ---------------------------------------------------------------------------
  // Engine A: Three.js concert scene
  // ---------------------------------------------------------------------------
  function startThreeEngine() {
    var THREE = window.THREE;
    if (!THREE) return false;
    var canvas = document.getElementById("sceneCanvas");
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
    } catch (e) {
      return false;
    }

    var reducedMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    var lowPower = (navigator.deviceMemory && navigator.deviceMemory <= 3) ||
      (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) || false;
    // Web views often hide how much memory a phone has, so the arena (by far the heaviest venue) checks for a phone
    var onPhone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || "");
    var FOV = 46;
    var TIER = 0.6;
    var MAX_LABELS = 28;

    var sharpness = Math.min(window.devicePixelRatio || 1, lowPower ? 1.25 : 2);
    renderer.setPixelRatio(sharpness);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = !lowPower;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x07070d);
    scene.fog = new THREE.FogExp2(0x07070d, 0.008);
    var camera = new THREE.PerspectiveCamera(FOV, 1, 0.15, 900);

    var hemi = new THREE.HemisphereLight(0xb9c4ff, 0x1a1420, 1);
    var key = new THREE.DirectionalLight(0xfff1dc, 1);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.05;
    var stageLeft = new THREE.PointLight(0x22d3ee, 1, 0, 1.6);
    var stageRight = new THREE.PointLight(0xff2d6f, 1, 0, 1.6);
    var stageWarm = new THREE.PointLight(0xffd9a0, 1, 0, 1.8);
    scene.add(hemi, key, key.target, stageLeft, stageRight, stageWarm);

    var S = createScenery(THREE, renderer, lowPower, seeded);
    var B = createBuildings(THREE, S, lowPower, seeded);
    scene.environment = S.environment;

    var sky = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x04040c) }, low: { value: new THREE.Color(0x130e1f) } },
      vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); }",
      fragmentShader: [
        "uniform vec3 top; uniform vec3 low; varying vec3 vDir;",
        "void main() {",
        "  gl_FragColor = vec4(mix(low, top, smoothstep(0.0, 0.55, normalize(vDir).y)), 1.0);",
        "  #include <colorspace_fragment>",
        "}"
      ].join("\\n")
    }));
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    scene.add(sky);

    var surroundGroup = new THREE.Group();
    var venueGroup = new THREE.Group();
    var markerGroup = new THREE.Group();
    scene.add(surroundGroup, venueGroup, markerGroup);

    var MOODS = {
      concert: { bg: 0x07060f, hemi: 1.75, sky: 0xb3a4ff, key: 0.95, keyColor: 0xd9ccff, stage: 1.5, beam: 0.85, exposure: 1.18, env: 0.4, crowd: 0x8f7fae, spill: 0xff5fae, ground: 0x1a1420, top: 0x04040c, haze: 0x130e1f, beams: [0x35c8f5, 0xff2d86, 0x7c4dff, 0xf4e9ff], screen: [0x5b12a8, 0xff2d86, 0xffb03a] },
      gala: { bg: 0x0f0b08, hemi: 1.45, sky: 0xffe0bd, key: 1.25, keyColor: 0xffdfae, stage: 0.7, beam: 0.3, exposure: 1.12, env: 0.75, crowd: 0xffe2c0, spill: 0xffb56b, ground: 0x5c4837, top: 0x101935, haze: 0x3a2b33, beams: [0xf5b82e, 0xffe3b0, 0xfb923c, 0xfff4dc], screen: [0x5b2c0b, 0xf5b82e, 0xfff0cc] },
      daylight: { bg: 0xa9bfd2, hemi: 2.7, sky: 0xe4ecff, key: 2.1, keyColor: 0xffffff, stage: 0.2, beam: 0.08, exposure: 1.1, env: 1, crowd: 0xffffff, spill: 0xffffff, ground: 0xa09b92, top: 0x4f86c6, haze: 0xb7c9d8, beams: [0xffffff, 0xdbeafe, 0xffffff, 0xfef3c7], screen: [0x1e3a8a, 0x38bdf8, 0xf0f9ff] }
    };

    var room = { w: 24, h: 20, span: 24 };
    var itemsById = {};
    var itemInfo = {};
    var pickables = [];
    var chairMeshes = [];
    var chairRefs = [];
    var ceiling = null;
    var ceilingHeight = 0;
    var labels = [];
    var beams = [];
    var sectors = [];
    var walls = [];
    var stageFocus = new THREE.Vector3(0, 2, -8);
    var stageSpan = 10;
    var surroundKey = "";
    var rimRadius = 0;
    var rimHeight = 0;
    var clock = { value: 0 };
    var focus = { itemId: null, seatId: null, view: "overview" };
    var degraded = false;
    var moodNow = MOODS.concert;
    var cityGroup = null;
    var showCrowd = null;
    var tierColors = {};
    var labelRects = [];

    // --- Small helpers ---------------------------------------------------------
    function seeded(seed) {
      var s = seed >>> 0;
      return function () {
        s = (s + 0x6d2b79f5) >>> 0;
        var t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function hashText(text) {
      var h = 2166136261;
      for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
      return h >>> 0;
    }

    function clearGroup(group) {
      group.traverse(function (node) {
        if (node === group) return;
        if (node.geometry && !node.geometry.userData.shared) node.geometry.dispose();
        if (node.isInstancedMesh) node.dispose();
        var mats = node.material ? (Array.isArray(node.material) ? node.material : [node.material]) : [];
        mats.forEach(function (m) {
          if (m.userData.shared) return;
          if (m.map && !m.map.userData.shared) m.map.dispose();
          m.dispose();
        });
      });
      group.clear();
    }

    function mergeParts(parts) {
      var pos = [];
      var nor = [];
      parts.forEach(function (part) {
        var g = part.toNonIndexed();
        Array.prototype.push.apply(pos, g.attributes.position.array);
        Array.prototype.push.apply(nor, g.attributes.normal.array);
        g.dispose();
        part.dispose();
      });
      var out = new THREE.BufferGeometry();
      out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
      out.userData.shared = true;
      return out;
    }

    function part(geo, x, y, z, rx, rz) {
      if (rx) geo.rotateX(rx);
      if (rz) geo.rotateZ(rz);
      return geo.translate(x, y, z);
    }

    var glowTexture = (function () {
      var c = document.createElement("canvas");
      c.width = c.height = 128;
      var ctx = c.getContext("2d");
      var g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "rgba(255,255,255,0.9)");
      g.addColorStop(0.35, "rgba(255,255,255,0.32)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      var t = new THREE.CanvasTexture(c);
      t.userData.shared = true;
      return t;
    })();

    // Distant people are pictures of the real models, chosen by the angle they are seen from
    var crowdTexture = S.crowdSheet();
    var pointScale = { value: 400 };
    var crowdLight = { value: new THREE.Color(0xffffff) };
    var crowdSpill = { value: new THREE.Color(0xffffff) };
    var PERSON_CELL = 2.2;

    function crowdMaterial(scale, near) {
      return new THREE.ShaderMaterial({
        uniforms: {
          map: { value: crowdTexture }, size: { value: PERSON_CELL * scale }, scale: pointScale, light: crowdLight, spill: crowdSpill,
          fogColor: { value: scene.fog.color }, fogDensity: { value: scene.fog.density }, near: { value: near || 1.5 }
        },
        vertexShader: [
          "attribute vec3 tint; attribute vec4 info; uniform float size; uniform float scale; uniform float near;",
          "varying vec3 vTint; varying vec2 vCell; varying vec2 vInfo; varying float vDepth;",
          "void main() {",
          "  vec3 c = position + vec3(0.0, size * 0.432, 0.0);",
          "  vec4 mv = modelViewMatrix * vec4(c, 1.0);",
          "  vec3 to = cameraPosition - c;",
          "  float side = mod(floor((atan(to.x, to.z) - info.y) / 1.5707963 + 0.5), 4.0);",
          "  float lift = atan(to.y, length(to.xz));",
          "  float row = lift < 0.34 ? 0.0 : lift < 0.88 ? 1.0 : 2.0;",
          "  vCell = vec2(mod(info.x, 3.0) * 4.0 + side, floor(info.x / 3.0 + 0.01) * 3.0 + row);",
          "  vTint = tint; vInfo = info.zw; vDepth = -mv.z;",
          "  gl_Position = projectionMatrix * mv;",
          "  gl_PointSize = max(size * scale / vDepth, 1.0);",
          "  if (vDepth < near) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);",
          "}"
        ].join("\\n"),
        fragmentShader: [
          "uniform sampler2D map; uniform vec3 fogColor; uniform float fogDensity; uniform vec3 light; uniform vec3 spill;",
          "varying vec3 vTint; varying vec2 vCell; varying vec2 vInfo; varying float vDepth;",
          "void main() {",
          "  vec4 px = texture2D(map, (vCell + vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)) / vec2(12.0, 6.0));",
          "  if (px.a < 0.45) discard;",
          "  px.rgb /= px.a;",
          "  vec3 skin = mix(vec3(0.085, 0.04, 0.024), vec3(0.4, 0.215, 0.125), vInfo.x);",
          "  vec3 base = vTint * px.r + skin * px.g + vec3(0.02, 0.024, 0.04) * px.b;",
          "  vec3 col = base * (light + spill * vInfo.y * 1.7);",
          "  float f = 1.0 - exp(-fogDensity * fogDensity * vDepth * vDepth);",
          "  gl_FragColor = vec4(mix(col, fogColor, f), 1.0);",
          "  #include <tonemapping_fragment>",
          "  #include <colorspace_fragment>",
          "}"
        ].join("\\n")
      });
    }

    function phoneMaterial(size) {
      return new THREE.ShaderMaterial({
        uniforms: { map: { value: glowTexture }, size: { value: size }, scale: pointScale, time: clock },
        vertexShader: [
          "attribute vec4 info; uniform float size; uniform float scale; varying float vSeed;",
          "void main() { vSeed = info.z; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(size * scale / -mv.z, 2.0, 26.0); }"
        ].join("\\n"),
        fragmentShader: [
          "uniform sampler2D map; uniform float time; varying float vSeed;",
          "void main() {",
          "  float on = 0.55 + 0.45 * sin(time * (0.7 + vSeed * 1.6) + vSeed * 40.0);",
          "  gl_FragColor = vec4(vec3(1.0, 0.95, 0.98) * texture2D(map, gl_PointCoord).a * on, 1.0);",
          "  #include <tonemapping_fragment>",
          "  #include <colorspace_fragment>",
          "}"
        ].join("\\n"),
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      });
    }

    function crowdPoints(list, mat) {
      var pos = [];
      var tint = [];
      var info = [];
      list.forEach(function (p) {
        pos.push(p.x, p.y, p.z);
        tint.push(p.r || 0, p.g || 0, p.b || 0);
        info.push(p.pose || 0, p.yaw || 0, p.look || 0, p.near || 0);
      });
      var g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("tint", new THREE.Float32BufferAttribute(tint, 3));
      g.setAttribute("info", new THREE.Float32BufferAttribute(info, 4));
      return new THREE.Points(g, mat);
    }

    // Pose numbers follow S.POSES. People face the stage and catch its light when close to it.
    var STANDING = [0, 1, 3, 4, 0, 3];
    var SEATED = [2, 5];
    var personTint = new THREE.Color();
    function dressPerson(x, y, z, rand, poses) {
      personTint.setHex(S.outfit(rand));
      return {
        x: x, y: y, z: z, r: personTint.r, g: personTint.g, b: personTint.b,
        pose: poses[Math.floor(rand() * poses.length)], look: rand(),
        yaw: Math.atan2(-(stageFocus.x - x), -(stageFocus.z - z)) + (rand() - 0.5) * 0.5,
        near: Math.exp(-Math.hypot(x - stageFocus.x, z - stageFocus.z) / (room.span * 0.4)) * (0.5 + rand() * 0.8)
      };
    }

    function solid(color, extra) {
      return new THREE.MeshStandardMaterial(Object.assign({ color: color, map: S.texture("blank"), roughness: 0.72, metalness: 0.1, envMapIntensity: 0.3, side: THREE.DoubleSide }, extra || {}));
    }

    function glowMat(color, opacity) {
      return new THREE.MeshBasicMaterial({
        map: glowTexture, color: color, transparent: true, opacity: opacity,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      });
    }

    function box(w, h, d, mat, x, y, z) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x || 0, y || 0, z || 0);
      return m;
    }

    function withShadow(mesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    }

    function toWorld(nx, ny) {
      return { x: ((nx - 50) / 100) * room.w, z: ((ny - 50) / 100) * room.h };
    }

    function pill(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function addLabel(title, detail, accent, position, priority, itemId) {
      var c = document.createElement("canvas");
      var ctx = c.getContext("2d");
      var titleText = String(title || "").slice(0, 20);
      ctx.font = "700 30px -apple-system, Roboto, sans-serif";
      var tw = ctx.measureText(titleText).width;
      ctx.font = "600 25px -apple-system, Roboto, sans-serif";
      var dw = detail ? ctx.measureText(detail).width : 0;
      c.width = Math.ceil(Math.max(tw, dw) + 48);
      c.height = detail ? 88 : 56;
      ctx = c.getContext("2d");
      ctx.fillStyle = "rgba(9,9,15,0.84)";
      pill(ctx, 2, 2, c.width - 4, c.height - 4, 20);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "700 30px -apple-system, Roboto, sans-serif";
      ctx.fillText(titleText, c.width / 2, detail ? 29 : 29);
      if (detail) {
        ctx.fillStyle = "#F5D48A";
        ctx.font = "600 25px -apple-system, Roboto, sans-serif";
        ctx.fillText(detail, c.width / 2, 62);
      }
      var tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      var sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false
      }));
      sprite.position.copy(position);
      sprite.renderOrder = 10;
      venueGroup.add(sprite);
      labels.push({ sprite: sprite, w: c.width, h: c.height, priority: priority, itemId: itemId });
    }

    // --- Stage lighting effects --------------------------------------------------
    var beamGeo = new THREE.CylinderGeometry(1, 0.08, 1, 18, 1, true);
    beamGeo.translate(0, 0.5, 0);
    beamGeo.userData.shared = true;

    function makeBeam(slot, length, radius) {
      var mat = new THREE.ShaderMaterial({
        uniforms: { tint: { value: new THREE.Color(0xffffff) }, power: { value: 0.4 } },
        vertexShader: [
          "varying float vAlong; varying vec3 vN; varying vec3 vV;",
          "void main() {",
          "  vAlong = position.y;",
          "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
          "  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);",
          "  gl_Position = projectionMatrix * mv;",
          "}"
        ].join(" "),
        fragmentShader: [
          "uniform vec3 tint; uniform float power; varying float vAlong; varying vec3 vN; varying vec3 vV;",
          "void main() {",
          "  float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);",
          "  float fade = pow(1.0 - vAlong, 1.35);",
          "  gl_FragColor = vec4(tint * edge * fade * power, 1.0);",
          "}"
        ].join(" "),
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
      });
      var mesh = new THREE.Mesh(beamGeo, mat);
      mesh.scale.set(radius, length, radius);
      mesh.renderOrder = 5;
      beams.push({ mesh: mesh, slot: slot, baseX: 0, baseZ: 0, swing: 0.12, phase: slot * 1.7 });
      return mesh;
    }

    function makeScreen(w, h) {
      var m = MOODS[currentSnapshot.lightingMood] || MOODS.concert;
      var mat = new THREE.ShaderMaterial({
        uniforms: {
          time: clock, aspect: { value: w / h }, dim: { value: 1 },
          c1: { value: new THREE.Color(m.screen[0]) }, c2: { value: new THREE.Color(m.screen[1]) }, c3: { value: new THREE.Color(m.screen[2]) }
        },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: [
          "uniform float time; uniform float aspect; uniform float dim; uniform vec3 c1; uniform vec3 c2; uniform vec3 c3; varying vec2 vUv;",
          "void main() {",
          "  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0) * 2.0;",
          "  float r = length(p); float a = atan(p.y, p.x);",
          "  float seg = 6.2831853 / 12.0; float k = abs(mod(a + time * 0.06, seg) - seg * 0.5) / (seg * 0.5);",
          "  float petal = smoothstep(0.1, 0.0, abs(r - 0.42 - 0.2 * k - 0.05 * sin(time * 0.8)));",
          "  float petal2 = smoothstep(0.12, 0.0, abs(r - 0.95 + 0.26 * k + 0.05 * sin(time * 0.6)));",
          "  float petal3 = smoothstep(0.16, 0.0, abs(r - 1.42 - 0.2 * k));",
          "  float rays = pow(1.0 - k, 3.0) * smoothstep(1.9, 0.1, r);",
          "  float wave = 0.5 + 0.5 * sin(r * 7.0 - time * 1.1 + k * 2.4);",
          "  vec3 col = mix(c1, c2, wave * 0.8);",
          "  col = mix(col, c3, clamp(petal + petal2 * 0.8 + petal3 * 0.6 + rays * 0.55, 0.0, 1.0));",
          "  col += (c3 * 0.6 + 0.4) * exp(-r * 5.5) * 1.6;",
          "  vec2 px = fract(vUv * vec2(90.0 * aspect, 90.0));",
          "  col *= 0.86 + 0.14 * step(0.18, px.x) * step(0.18, px.y);",
          "  gl_FragColor = vec4(col * 1.05 * dim, 1.0);",
          "  gl_FragColor = linearToOutputTexel(gl_FragColor);",
          "}"
        ].join(" "),
        side: THREE.DoubleSide
      });
      mat.userData.screen = true;
      return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    }

    function buildStage(group, w, d, p, performers) {
      var deckH = Math.max(1.1, Math.min(2.2, w * 0.05));
      var rigH = Math.max(3.6, Math.min(13, w * 0.34));
      var black = solid(0x0d0d13, { roughness: 0.9 });

      p.box("blackGloss", w, deckH, d, 0, deckH / 2, 0);
      p.box("blackDrape", w * 0.99, deckH * 0.92, 0.05, 0, deckH * 0.46, d / 2 + 0.02);
      var edge = new THREE.MeshBasicMaterial({ color: 0xffc766, toneMapped: false });
      group.add(box(w, 0.035, 0.03, edge, 0, deckH - 0.03, d / 2 + 0.05));


      var frontGlow = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.5, Math.max(d * 1.8, w * 0.5)), glowMat(0xff3d9a, 0.55));
      frontGlow.rotation.x = -Math.PI / 2;
      frontGlow.position.set(0, 0.06, d / 2 + w * 0.12);
      group.add(frontGlow);

      var deckGlow = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.98, d * 0.98), glowMat(0xff5cb0, 0.7));
      deckGlow.rotation.x = -Math.PI / 2;
      deckGlow.position.set(0, deckH + 0.03, 0);
      group.add(deckGlow);

      // Roof truss and towers
      var t = Math.max(0.34, w * 0.018);
      var tx = w / 2 + t;
      [-tx, tx].forEach(function (x) {
        [-d / 2, d / 2].forEach(function (z) { p.truss([x, 0, z], [x, deckH + rigH, z], t); });
        p.truss([x, deckH + rigH, -d / 2], [x, deckH + rigH, d / 2], t);
      });
      [-d / 2, 0, d / 2].forEach(function (z) { p.truss([-tx, deckH + rigH, z], [tx, deckH + rigH, z], t); });
      p.box("black", w + t * 4, 0.12, d + t * 3, 0, deckH + rigH + t * 0.7, 0);
      p.box("blackDrape", w, rigH, 0.06, 0, deckH + rigH / 2, -d / 2 + 0.03);

      // LED wall and side screens
      var sw = w * 0.8;
      var sh = Math.min(rigH * 0.76, sw * 0.5);
      group.add(box(sw + 0.3, sh + 0.3, 0.18, black, 0, deckH + sh / 2 + rigH * 0.12, -d / 2 + 0.14));
      var main = makeScreen(sw, sh);
      main.position.set(0, deckH + sh / 2 + rigH * 0.12, -d / 2 + 0.26);
      group.add(main);
      [-1, 1].forEach(function (side) {
        var holder = new THREE.Group();
        var pw = w * 0.19;
        var ph = pw * 0.7;
        holder.position.set(side * (w / 2 + pw * 0.62), deckH + rigH * 0.62, d * 0.12);
        holder.rotation.y = -side * 0.28;
        var panel = makeScreen(pw, ph);
        panel.position.z = 0.11;
        holder.add(box(pw + 0.16, ph + 0.16, 0.14, black), panel);
        group.add(holder);
        p.truss([side * (w / 2 + pw * 0.62), 0, d * 0.02], [side * (w / 2 + pw * 0.62), deckH + rigH * 0.95, d * 0.02], t);
        // Speaker line arrays
        for (var s = 0; s < 6; s++) {
          var sp = box(w * 0.05, rigH * 0.07, w * 0.035, black, side * w * 0.46, deckH + rigH * 0.9 - s * rigH * 0.078, d / 2 + 0.1 - s * s * 0.012);
          sp.rotation.x = s * 0.05;
          group.add(sp);
        }
      });

      B.bandGear(p, w, d, deckH, Math.max(1, Math.min(1.5, w / 22))).forEach(function (q) { performers.push(q); });
      for (var h = 0; h < 9; h++) {
        p.cyl("black", t * 0.4, t * 0.55, t * 1.1, (h / 8 - 0.5) * w * 0.92, deckH + rigH - t * 1.2, d / 2, 10, 0.5);
      }

      // Fixtures, skyward fan and downlights
      var fan = lowPower ? 8 : 12;
      for (var i = 0; i < fan; i++) {
        var u = i / (fan - 1) - 0.5;
        var beam = makeBeam(i, rigH * 4.4, rigH * 0.3);
        beam.position.set(u * w * 0.9, deckH + rigH, 0);
        var rec = beams[beams.length - 1];
        rec.baseZ = -u * 1.05;
        rec.baseX = 0.14;
        group.add(beam);
        var lamp = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glowTexture, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
        }));
        lamp.position.set(u * w * 0.9, deckH + rigH - t * 2.6, d / 2);
        lamp.scale.setScalar(Math.max(0.6, w * 0.035));
        rec.lamp = lamp;
        group.add(lamp);
      }
      for (var k = 0; k < 4; k++) {
        var v = k / 3 - 0.5;
        var down = makeBeam(k + 1, rigH * 1.04, rigH * 0.13);
        down.position.set(v * w * 0.72, deckH + rigH, d / 2);
        var rd = beams[beams.length - 1];
        rd.baseX = Math.PI - 0.32;
        rd.baseZ = v * 0.5;
        rd.swing = 0.07;
        group.add(down);
      }
      // Light spilling off the screens into the haze
      [[0xff2d86, 1.9, 0.34, -0.3], [0x8b5cf6, 2.9, 0.2, -0.45]].forEach(function (h) {
        var haze = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glowTexture, color: h[0], transparent: true, opacity: h[2], blending: THREE.AdditiveBlending, depthWrite: false, fog: false
        }));
        haze.scale.set(w * h[1], w * h[1] * 0.62, 1);
        haze.position.set(0, deckH + rigH * 0.6, d * h[3]);
        group.add(haze);
      });
      return deckH + rigH;
    }

    // --- Decorative stands (arena / festival only, never pickable) ---------------
    function bowlPoint(theta, a, b) {
      var c = Math.cos(theta);
      var s = Math.sin(theta);
      var r = Math.pow(Math.pow(Math.abs(c) / a, 2.8) + Math.pow(Math.abs(s) / b, 2.8), -1 / 2.8);
      return [c * r, s * r];
    }

    function buildSurround(kind, stagePos) {
      var key = [kind, room.w, room.h, stagePos.x.toFixed(1), stagePos.z.toFixed(1)].join("|");
      if (key === surroundKey) return;
      surroundKey = key;
      clearGroup(surroundGroup);
      sectors = [];
      rimRadius = 0;
      rimHeight = 0;
      cityGroup = null;
      if (!kind) return;

      var k = Math.max(0.55, room.span / 46);
      var a0 = (room.w / 2) * 1.27 + 0.8 * k;
      var b0 = (room.h / 2) * 1.27 + 0.8 * k;
      var profile = [[0, 0], [0, 1.1 * k]];
      var seatRows = [];
      var off = 0;
      var y = 1.1 * k;
      function tier(rows, run, rise, start) {
        for (var i = 0; i < rows; i++) {
          seatRows.push({ off: off + run * 0.5, y: y + 0.02, upper: start });
          off += run;
          profile.push([off, y]);
          y += rise;
          profile.push([off, y]);
        }
      }
      tier(kind === "arena" ? 9 : 7, 0.82 * k, 0.48 * k, 0);
      var ribbonAt = null;
      if (kind === "arena") {
        off += 1.2 * k;
        profile.push([off, y]);
        ribbonAt = { off: off - 0.02, y: y };
        y += 2.1 * k;
        profile.push([off, y]);
        tier(11, 0.8 * k, 0.68 * k, 1);
      }
      profile.push([off + 0.9 * k, y], [off + 0.9 * k, 0]);
      rimHeight = y;
      rimRadius = Math.min(a0, b0) + off;

      var stageAngle = Math.atan2(stagePos.z, stagePos.x);
      var step = kind === "festival" ? S.material("grass")
        : new THREE.MeshStandardMaterial({ map: S.texture("standSeats"), roughness: 0.9, envMapIntensity: 0.3, side: THREE.DoubleSide });
      var stairs = kind === "festival" ? step : S.material("concrete");
      var crowdMat = crowdMaterial(Math.min(1.5, k * 0.95), 1.5);
      var phoneMat = phoneMaterial(0.34 * k);
      var arcadeMat = new THREE.MeshBasicMaterial({ color: 0xffb35c, side: THREE.DoubleSide });
      var ribbonMat = new THREE.MeshBasicMaterial({ color: 0xf6f4ff, side: THREE.DoubleSide, toneMapped: false });
      var haloMat = new THREE.MeshBasicMaterial({ color: 0xa99cff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      var COUNT = 20;
      var SUB = 6;
      var rand = seeded(91);
      var tint = new THREE.Color();

      // Two neighbouring slices of the arena share their meshes: same shapes, half the drawing work
      var PAIR = kind === "arena" ? 2 : 1;
      var pending = [];
      function strip(points, mat, group, from, to, more) {
        var part = pending.find(function (q) { return q.mat === mat; });
        if (!part) pending.push(part = { mat: mat, verts: [], uvs: [] });
        sweep(points, part.verts, from, to, part.uvs);
        if (more) sweep(more, part.verts, from, to, part.uvs);
      }

      function finishSector(group) {
        pending.forEach(function (q) { addPiece(q.verts, q.uvs, q.mat, group); });
        pending = [];
      }

      function addPiece(verts, uvs, mat, group) {
        var g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
        g.computeVertexNormals();
        group.add(new THREE.Mesh(g, mat));
      }

      // Each row takes one texture repeat: seats on the tread, concrete on the riser
      var around = (a0 + b0) * 0.62 / 2.3;
      function sweep(points, verts, from, to, uvs) {
        for (var j = 0; j < SUB; j++) {
          var t0 = from + ((to - from) * j) / SUB;
          var t1 = from + ((to - from) * (j + 1)) / SUB;
          for (var p = 0; p < points.length - 1; p++) {
            var A = bowlPoint(t0, a0 + points[p][0], b0 + points[p][0]);
            var B = bowlPoint(t1, a0 + points[p][0], b0 + points[p][0]);
            var C = bowlPoint(t0, a0 + points[p + 1][0], b0 + points[p + 1][0]);
            var D = bowlPoint(t1, a0 + points[p + 1][0], b0 + points[p + 1][0]);
            var y0 = points[p][1];
            var y1 = points[p + 1][1];
            verts.push(A[0], y0, A[1], C[0], y1, C[1], B[0], y0, B[1], B[0], y0, B[1], C[0], y1, C[1], D[0], y1, D[1]);
            var v0 = p % 2 ? 1 : 0.45;
            var v1 = p % 2 ? 0.5 : 0;
            uvs.push(t0 * around, v0, t0 * around, v1, t1 * around, v0, t1 * around, v0, t0 * around, v1, t1 * around, v1);
          }
        }
      }

      var sector = null;
      var people = [];
      var phones = [];
      for (var s = 0; s < COUNT; s++) {
        var from = (s / COUNT) * Math.PI * 2;
        var to = ((s + 0.94) / COUNT) * Math.PI * 2;
        var full = ((s + 1) / COUNT) * Math.PI * 2;
        var mid = (from + full) / 2;
        var away = Math.abs(Math.atan2(Math.sin(mid - stageAngle), Math.cos(mid - stageAngle)));
        if (kind === "festival" && away < 1.15) continue;
        if (s % PAIR === 0 || !sector) {
          sector = new THREE.Group();
          people = [];
          phones = [];
        }
        strip(profile, step, sector, from, to);
        if (kind === "arena") strip(profile, stairs, sector, to, full);
        if (kind === "arena") {
          strip([[off + 0.85 * k, y + 0.15 * k], [off + 0.85 * k, y + 0.75 * k], [off + 0.35 * k, y + 0.75 * k]], ribbonMat, sector, from, full,
            [[ribbonAt.off, ribbonAt.y + 0.8 * k], [ribbonAt.off, ribbonAt.y + 1.1 * k]]);
          strip([[off + 0.95 * k, 0.4 * k], [off + 0.95 * k, 3.1 * k]], arcadeMat, sector, from, to);
          strip([[off + 0.8 * k, y - 0.7 * k], [off + 0.8 * k, y + 1.4 * k]], haloMat, sector, from, full);
        }
        // Seats behind the stage stay mostly empty, as at a real show.
        var fill = away < 0.6 ? 0.12 : 0.86;
        var perRow = lowPower ? 24 : kind === "arena" && onPhone ? 42 : 60;
        for (var r = 0; r < seatRows.length; r++) {
          for (var n = 0; n < perRow; n++) {
            if (rand() > fill) continue;
            var th = from + (to - from) * ((n + 0.2 + rand() * 0.6) / perRow);
            var pt = bowlPoint(th, a0 + seatRows[r].off, b0 + seatRows[r].off);
            var py = seatRows[r].y + rand() * 0.12 * k;
            people.push(dressPerson(pt[0], py, pt[1], rand, kind === "arena" && rand() < 0.55 ? SEATED : STANDING));
            if (rand() > 0.955) phones.push({ x: pt[0], y: py + 1.5, z: pt[1], look: rand() });
          }
        }
        if (s % PAIR !== PAIR - 1) continue;
        finishSector(sector);
        sector.add(crowdPoints(people, crowdMat), crowdPoints(phones, phoneMat));
        var facing = PAIR === 2 ? from : mid;
        sector.userData.dir = [Math.cos(facing), Math.sin(facing)];
        surroundGroup.add(sector);
        sectors.push(sector);
      }
      if (kind === "arena") buildCity(a0 + off + k, b0 + off + k, k);
    }

    // Night city around the stadium: one painted ground plus one batch of buildings
    function buildCity(a, b, k) {
      cityGroup = new THREE.Group();
      var half = room.span * 5;
      var N = 1024;
      var c = document.createElement("canvas");
      c.width = c.height = N;
      var ctx = c.getContext("2d");
      var rand = seeded(417);
      var px = N / (half * 2);
      ctx.fillStyle = "#15111b";
      ctx.fillRect(0, 0, N, N);
      function ring(grow, width, color) {
        ctx.beginPath();
        for (var i = 0; i <= 96; i++) {
          var p = bowlPoint((i / 96) * Math.PI * 2, a + grow, b + grow);
          ctx.lineTo(N / 2 + p[0] * px, N / 2 + p[1] * px);
        }
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(N / 2, N / 2);
      ctx.rotate(0.3);
      for (var g = -13; g <= 13; g++) {
        var major = g % 3 === 0;
        ctx.fillStyle = major ? "rgba(236,150,64,0.62)" : "rgba(190,122,66,0.36)";
        ctx.fillRect(g * 56 - 2, -N, major ? 5 : 3, N * 2);
        ctx.fillRect(-N, g * 56 - 2, N * 2, major ? 5 : 3);
      }
      for (var l = 0; l < 5200; l++) {
        var along = (rand() - 0.5) * 2 * N;
        var across = Math.round((rand() - 0.5) * 26) * 56 + (rand() < 0.5 ? -3 : 4);
        ctx.fillStyle = rand() < 0.72 ? "rgba(255,190,104,0.95)" : rand() < 0.6 ? "rgba(255,244,226,0.95)" : "rgba(255,84,70,0.9)";
        if (rand() < 0.5) ctx.fillRect(along, across, 2, 2);
        else ctx.fillRect(across, along, 2, 2);
      }
      // Car parks
      for (var lot = 0; lot < 26; lot++) {
        var lx = Math.round((rand() - 0.5) * 16) * 56 + 8;
        var ly = Math.round((rand() - 0.5) * 16) * 56 + 8;
        ctx.fillStyle = "rgba(122,96,92,0.6)";
        ctx.fillRect(lx, ly, 42, 42);
        for (var car = 0; car < 60; car++) {
          ctx.fillStyle = rand() < 0.3 ? "#d9d2cf" : "#4a4450";
          ctx.fillRect(lx + 2 + (car % 10) * 4, ly + 3 + Math.floor(car / 10) * 6.6, 1.8, 3);
        }
      }
      ctx.restore();
      ring(4 * k, 15 * k * px, "#171119");
      ring(3.4 * k, 10 * k * px, "rgba(236,156,70,0.45)");
      ring(1.8 * k, 5 * k * px, "rgba(255,196,110,0.85)");
      ctx.fillStyle = "#1e1730";
      ctx.fill();
      var tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      var ground = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff }));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.04;
      surroundGroup.add(ground);

      var blocks = new S.Batch();
      var pen = S.pen(blocks);
      var total = lowPower ? 130 : 330;
      for (var q = 0; q < total; q++) {
        var ang = rand() * Math.PI * 2;
        var dist = Math.max(a, b) * 1.45 + Math.pow(rand(), 0.8) * room.span * 2.9;
        var high = room.span * (0.05 + Math.pow(rand(), 3) * 0.24);
        var bw = room.span * (0.07 + rand() * 0.1);
        var bd = room.span * (0.07 + rand() * 0.1);
        var bx = Math.cos(ang) * dist;
        var bz = Math.sin(ang) * dist;
        pen.box("skyscraper", bw, high, bd, bx, high / 2, bz, -0.3);
        pen.box("paintDark", bw * 1.03, 0.6, bd * 1.03, bx, high + 0.2, bz, -0.3);
        if (q % 3 === 0) pen.box("grey", bw * 0.3, 1.8, bd * 0.24, bx, high + 1.2, bz, -0.3);
      }
      blocks.flush(cityGroup);
      surroundGroup.add(cityGroup);
    }

    // --- Venue ------------------------------------------------------------------
    function formatPrice(it) {
      if (!it.price) return "Free";
      var p = it.price;
      var text = p >= 1000000 ? (p / 1000000).toFixed(p % 1000000 ? 1 : 0) + "M" : p >= 1000 ? (p / 1000).toFixed(p % 1000 ? 1 : 0) + "K" : String(p);
      return (it.currency || "RWF") + " " + text;
    }

    // Free seats are coloured by price, dearest first. Sold and held seats keep their status colour.
    var PRICE_COLORS = ["#FF3D86", "#9B5CFF", "#4F6BFF", "#2DD4BF", "#A3E635"];
    function priceTiers(items) {
      var prices = [];
      items.forEach(function (it) {
        if (it.bookable && prices.indexOf(it.price || 0) < 0) prices.push(it.price || 0);
      });
      prices.sort(function (a, b) { return b - a; });
      tierColors = {};
      prices.forEach(function (p, i) {
        tierColors[p] = PRICE_COLORS[prices.length <= 5 ? i : Math.floor((i * 5) / prices.length)];
      });
      var panel = document.getElementById("prices");
      panel.textContent = "";
      if (!prices.length) return;
      var head = document.createElement("b");
      head.textContent = "AVAILABLE, BY PRICE";
      panel.appendChild(head);
      function row(color, text) {
        var line = document.createElement("div");
        var dot = document.createElement("i");
        dot.style.background = color;
        line.appendChild(dot);
        line.appendChild(document.createTextNode(text));
        panel.appendChild(line);
      }
      var currency = (items.find(function (it) { return it.bookable; }) || {}).currency;
      PRICE_COLORS.forEach(function (color) {
        var own = prices.filter(function (p) { return tierColors[p] === color; });
        if (!own.length) return;
        var low = formatPrice({ price: own[own.length - 1], currency: currency });
        row(color, own.length > 1 ? low + " - " + formatPrice({ price: own[0], currency: currency }) : low);
      });
      row("#3B4252", "Sold");
    }

    function applyLightingMood(mood) {
      var m = MOODS[mood] || MOODS.concert;
      scene.background.setHex(m.bg);
      scene.fog.color.setHex(m.haze);
      sky.material.uniforms.top.value.setHex(m.top);
      sky.material.uniforms.low.value.setHex(m.haze);
      S.setDaylight(m === MOODS.daylight);
      hemi.color.setHex(m.sky);
      hemi.groundColor.setHex(m.ground);
      S.setReflections(m.env);
      crowdLight.value.setHex(m.crowd);
      crowdSpill.value.setHex(m.spill);
      moodNow = m;
      hemi.intensity = m.hemi;
      key.intensity = m.key;
      key.color.setHex(m.keyColor);
      renderer.toneMappingExposure = m.exposure;
      var reach = Math.pow(Math.max(8, stageSpan), 1.6);
      stageLeft.color.setHex(m.beams[0]);
      stageRight.color.setHex(m.beams[1]);
      stageLeft.intensity = stageRight.intensity = reach * 0.55 * m.stage;
      stageWarm.intensity = reach * 0.3 * m.stage;
      beams.forEach(function (b) {
        var hex = m.beams[b.slot % m.beams.length];
        b.mesh.material.uniforms.tint.value.setHex(hex);
        b.mesh.material.uniforms.power.value = m.beam;
        if (b.lamp) b.lamp.material.color.setHex(hex);
      });
      venueGroup.traverse(function (n) {
        if (n.material && n.material.userData && n.material.userData.screen) {
          n.material.uniforms.c1.value.setHex(m.screen[0]);
          n.material.uniforms.c2.value.setHex(m.screen[1]);
          n.material.uniforms.c3.value.setHex(m.screen[2]);
        }
      });
    }

    var CENTRE_FACING = { round_table: 1, square_table: 1, rect_table: 1, conference_table: 1 };

    function rebuildScene(snap) {
      clearGroup(venueGroup);
      pickables = [];
      labels = [];
      beams = [];
      walls = [];
      chairMeshes = [];
      ceiling = null;
      chairRefs = [];
      itemsById = {};
      itemInfo = {};

      room.w = Math.max(12, Math.min(72, snap.widthMeters || 24));
      room.h = Math.max(12, Math.min(72, snap.heightMeters || 20));
      room.span = Math.max(room.w, room.h);
      scene.fog.density = (snap.surround ? 0.2 : 0.26) / room.span;

      var items = snap.items || [];
      var stage = items.find(function (x) { return x.kind === "stage"; }) ||
        items.find(function (x) { return x.kind === "dj_booth"; }) ||
        items.find(function (x) { return x.kind === "platform"; });
      var sp = stage ? toWorld(stage.x, stage.y) : { x: 0, z: -room.h * 0.45 };
      stageSpan = stage ? Math.max(3, (stage.width / 100) * room.w) : room.w * 0.4;
      stageFocus.set(sp.x, Math.max(2, stageSpan * 0.16), sp.z);
      var lightY = Math.max(4, stageSpan * 0.3);
      stageLeft.position.set(sp.x - stageSpan * 0.42, lightY, sp.z + stageSpan * 0.3);
      stageRight.position.set(sp.x + stageSpan * 0.42, lightY, sp.z + stageSpan * 0.3);
      stageWarm.position.set(sp.x, lightY * 0.9, sp.z + stageSpan * 0.12);
      key.position.set(room.span * 0.35, room.span * 0.95, room.span * 0.5);
      var sc = key.shadow.camera;
      sc.left = sc.bottom = -room.span * 0.75;
      sc.right = sc.top = room.span * 0.75;
      sc.far = room.span * 3;
      sc.updateProjectionMatrix();

      showCrowd = null;
      priceTiers(items);
      if (!degraded) {
        var wanted = snap.surround === "arena" && onPhone ? Math.min(sharpness, 1.5) : sharpness;
        if (renderer.getPixelRatio() !== wanted) renderer.setPixelRatio(wanted);
      }
      buildSurround(snap.surround || null, sp);

      var style = snap.style || "custom";
      var outdoor = style === "festival" || style === "arena";
      var fit3d = new S.Batch();
      var world = S.pen(fit3d);
      var blobs = [];
      var cast = {};
      function person(q) { (cast[q.pose] || (cast[q.pose] = [])).push(q); blobs.push([q.x, q.y + 0.02, q.z, 0.42, 0.42]); }

      var apron = new THREE.Mesh(
        new THREE.CircleGeometry(room.span * 5, 48),
        solid(style === "festival" ? 0x2a3a1b : 0x39402f, { roughness: 1 })
      );
      apron.rotation.x = -Math.PI / 2;
      apron.position.y = -0.2;
      apron.visible = snap.surround !== "arena";
      venueGroup.add(apron);
      if (outdoor) {
        if (style === "festival") {
          world.box("grass", room.w * 1.9, 0.1, room.h * 1.9, 0, -0.06, 0);
          B.grounds(world, room, true);
        } else world.box("floorDark", room.w + 0.8, 0.1, room.h + 0.8, 0, -0.05, 0);
      }

      var chairs = [];
      var crowd = [];
      var doors = [];
      var tables = [];
      var stageTop = 0;
      var budget3d = lowPower ? 60 : 190;
      var crowdBudget = lowPower ? 420 : 1500;
      var tableCount = items.filter(function (x) { return CENTRE_FACING[x.kind]; }).length;

      var decorChairs = [];
      items.forEach(function (it) {
        var pos = toWorld(it.x, it.y);
        var w = Math.max(0.7, (it.width / 100) * room.w);
        var d = Math.max(0.7, (it.height / 100) * room.h);
        var rotY = -((it.rotation || 0) * Math.PI) / 180;
        var cos = Math.cos(rotY);
        var sin = Math.sin(rotY);
        var isStage = it.kind === "stage" || it.kind === "platform" || it.kind === "dj_booth";
        var baseY = isStage ? 0 : (it.elevation || 0) * TIER;
        var tierColor = tierColors[it.price || 0] || "#22C55E";
        var accentHex = it.bookable && it.status === "available" ? tierColor : it.statusColor || "#22C55E";
        var accent = new THREE.Color(accentHex);
        var topY = 1;

        var group = new THREE.Group();
        group.position.set(pos.x, baseY, pos.z);
        group.rotation.y = rotY;
        venueGroup.add(group);

        // Seats in local metres; the footprint includes chairs outside the object
        var seats = (it.seatNodes || []).map(function (n) {
          return { node: n, x: (n.ox / 100) * room.w, z: (n.oy / 100) * room.h };
        });
        var fw = w;
        var fd = d;
        seats.forEach(function (n) {
          fw = Math.max(fw, Math.abs(n.x) * 2 + 1);
          fd = Math.max(fd, Math.abs(n.z) * 2 + 1.1);
        });

        group.updateMatrixWorld(true);
        var p = S.pen(fit3d, group.matrixWorld);
        // Things with a back turn it to the nearest wall
        var toRoom = group.matrixWorld.clone();
        if (it.y > 50) toRoom.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
        var pr = S.pen(fit3d, toRoom);
        var isTable = !!CENTRE_FACING[it.kind];
        var booth = it.kind === "vip_booth" || it.kind === "vvip_section";
        var put = function (q) {
          var v = new THREE.Vector3(q.x, q.y, q.z).applyMatrix4(q.room ? toRoom : group.matrixWorld);
          person({
            x: v.x, y: v.y, z: v.z, yaw: (q.yaw || 0) + rotY + (q.room && it.y > 50 ? Math.PI : 0), pose: q.pose,
            cloth: q.cloth, lite: q.lite, scale: q.scale || 1, shade: (hashText(it.id + q.x) % 97) / 97
          });
        };

        if (baseY > 0) {
          var deck = style === "festival" || style === "restaurant" ? "oak" : style === "hotel" || style === "wedding" || style === "conference" ? "rug" : "paintDark";
          p.box(deck, fw + 0.3, baseY, fd + 0.3, 0, -baseY / 2, 0);
          p.box(deck === "rug" ? "brass" : "metal", fw + 0.34, 0.04, 0.05, 0, -0.03, fd / 2 + 0.16);
          p.box(deck, 1.6, baseY / 2, 0.36, 0, -baseY * 0.75, fd / 2 + 0.32);
          blobs.push([pos.x, 0.01, pos.z, fw * 0.66, fd * 0.66]);
        }

        if (it.kind === "stage") {
          var built = style === "wedding" ? B.weddingStage(p, w, d) : style === "hotel" || style === "custom" ? B.galaStage(p, w, d)
            : style === "conference" ? B.speakerStage(p, w, d) : null;
          if (built) {
            topY = built.top;
            built.people.forEach(function (q) {
              put(q);
              if (q.seat) decorChairs.push({ x: q.x, y: q.y, z: q.z, yaw: q.yaw, m: group.matrixWorld, rot: rotY, color: style === "wedding" ? "#F2EBDD" : "#39404E" });
            });
            if (built.screen) {
              var panel = built.screen.kind === "slide"
                ? new THREE.Mesh(new THREE.PlaneGeometry(built.screen.w, built.screen.h), new THREE.MeshBasicMaterial({ map: B.slideTexture(), toneMapped: false }))
                : makeScreen(built.screen.w, built.screen.h);
              panel.position.set(built.screen.x, built.screen.y, built.screen.z);
              group.add(panel);
            }
          } else {
            var performers = [];
            topY = buildStage(group, w, d, p, performers);
            performers.forEach(put);
          }
          stageTop = topY;
        } else if (it.kind === "platform") {
          p.box("walnut", w, 0.6, d, 0, 0.3, 0);
          p.box("brass", w, 0.04, 0.03, 0, 0.57, d / 2 + 0.015);
        } else if (it.kind === "dj_booth") {
          var bw = Math.min(w * 0.7, 4.2);
          p.box("blackGloss", w, 0.45, d, 0, 0.225, 0);
          p.box("black", bw, 1.05, 0.7, 0, 0.97, d * 0.12);
          p.box("darkMetal", bw * 0.9, 0.07, 0.6, 0, 1.53, d * 0.12);
          [-0.3, 0.3].forEach(function (q) {
            p.cyl("chrome", 0.17, 0.17, 0.03, q * bw, 1.58, d * 0.12, 24);
            p.box("screenLight", 0.24, 0.12, 0.02, q * bw * 0.55, 1.63, d * 0.12 - 0.14, 0, -0.5);
          });
          [-1, 1].forEach(function (side) {
            for (var s = 0; s < 3; s++) {
              p.box("black", 0.75, 0.72, 0.62, side * (w / 2 - 0.45), 0.81 + s * 0.74, -d * 0.05);
              p.cyl("paintDark", 0.27, 0.27, 0.03, side * (w / 2 - 0.45), 0.81 + s * 0.74, -d * 0.05 + 0.32, 20, Math.PI / 2);
              p.cyl("darkMetal", 0.1, 0.1, 0.04, side * (w / 2 - 0.45), 0.81 + s * 0.74, -d * 0.05 + 0.33, 14, Math.PI / 2);
            }
          });
          var dj = makeScreen(bw * 0.96, 0.8);
          dj.position.set(0, 0.96, d * 0.12 + 0.36);
          group.add(dj);
          put({ x: 0, y: 0.45, z: d * 0.12 - 0.62, yaw: Math.PI, pose: "cheer", cloth: 0x1c1d22 });
          for (var b = 0; b < 4; b++) {
            var u = b / 3 - 0.5;
            var bm = makeBeam(b, style === "wedding" ? 4 : 7, 0.6);
            bm.position.set(u * w, 0.5, -d * 0.3);
            beams[beams.length - 1].baseZ = -u * 1.1;
            group.add(bm);
          }
          if (!stageTop) stageTop = 3;
          topY = 2.8;
        } else if (it.kind === "dance_floor") {
          var led = style === "club" || style === "concert" || style === "festival";
          p.box(led ? "blackGloss" : "parquet", w, 0.07, d, 0, 0.02, 0);
          [-1, 1].forEach(function (side) {
            p.box(led ? "chrome" : "brass", w + 0.12, 0.08, 0.06, 0, 0.02, side * d / 2);
            p.box(led ? "chrome" : "brass", 0.06, 0.08, d, side * w / 2, 0.02, 0);
          });
          if (led) {
            var df = makeScreen(w, d);
            df.rotation.x = -Math.PI / 2;
            df.position.y = 0.065;
            df.material.uniforms.dim.value = 0.5;
            group.add(df);
          }
          var dr = seeded(hashText(it.id) + 5);
          for (var g = 0; g < (led ? 16 : 8); g++) {
            var ga = dr() * Math.PI * 2;
            put({
              x: Math.cos(ga) * Math.sqrt(dr()) * w * 0.4, y: 0.06, z: Math.sin(ga) * Math.sqrt(dr()) * d * 0.4,
              yaw: dr() * 6.28, pose: ["cheer", "standHer", "stand", "phoneHer"][Math.floor(dr() * (led ? 4 : 3))], cloth: S.outfit(dr)
            });
          }
          topY = 1.2;
        } else if (it.kind === "round_table") {
          var radius = Math.min(w, d) / 2;
          // Real tables are 1.8 m across; very large footprints keep room for the chairs
          S.roundTable(p, radius, it.seats, style);
          tables.push([pos.x, pos.z]);
          blobs.push([pos.x, baseY + 0.015, pos.z, radius * 1.5, radius * 1.5]);
        } else if (isTable) {
          S.boxTable(p, w, d, it.seats, style);
          tables.push([pos.x, pos.z]);
          blobs.push([pos.x, baseY + 0.015, pos.z, w * 0.75, d * 0.8]);
        } else if (booth) {
          p.box(style === "conference" ? "officeCarpet" : style === "festival" ? "oak" : "rug", fw, 0.04, fd, 0, 0.02, 0);
          if (style !== "conference") {
            var spots = Math.max(1, Math.min(4, Math.round(w / 4)));
            for (var tb = 0; tb < spots; tb++) {
              var tx0 = ((tb + 0.5) / spots - 0.5) * w;
              p.box("marble", Math.min(1.5, (w / spots) * 0.5), 0.05, Math.min(0.8, d * 0.3), tx0, 0.45, 0);
              p.box("brass", Math.min(1.2, (w / spots) * 0.4), 0.42, 0.05, tx0, 0.22, 0);
              S.centrepiece(p, "club", 0.475, tx0, 0);
            }
            if (style === "festival" || style === "arena") {
              [-1, 1].forEach(function (side) {
                p.bar("metal", [side * fw / 2, 1.05, -fd / 2], [side * fw / 2, 1.05, fd / 2], 0.03);
                for (var rl = 0; rl <= 5; rl++) p.bar("metal", [side * fw / 2, 0, (rl / 5 - 0.5) * fd], [side * fw / 2, 1.05, (rl / 5 - 0.5) * fd], 0.02);
              });
              p.box("glass", fw, 0.8, 0.02, 0, 0.5, -fd / 2);
              p.bar("metal", [-fw / 2, 0.95, -fd / 2], [fw / 2, 0.95, -fd / 2], 0.03);
            } else {
              // Low tufted partition with planting behind the sofas
              p.box("sofaDark", fw + 0.2, 0.95, 0.16, 0, 0.475, fd / 2 + 0.06);
              p.box("brass", fw + 0.22, 0.03, 0.2, 0, 0.965, fd / 2 + 0.06);
            }
          }
        } else if (it.kind === "seating_row") {
          p.box("concrete", fw + 0.3, 0.12, fd, 0, 0.06, 0);
          p.box("warmLight", fw, 0.02, 0.02, 0, 0.1, fd / 2 + 0.012);
        } else if (it.kind === "standing_zone") {
          var rand = seeded(hashText(it.id));
          if (style === "conference") {
            // A seated audience in rows
            var colsN = Math.max(2, Math.floor((w - 0.6) / 0.72));
            var rowsN = Math.max(1, Math.min(Math.floor((d - 0.4) / 1.05), Math.ceil(it.seats / colsN)));
            for (var sr = 0; sr < rowsN; sr++) {
              for (var sc0 = 0; sc0 < colsN; sc0++) {
                var lx = ((sc0 + 0.5) / colsN - 0.5) * (w - 0.4);
                var lz = (sr / Math.max(1, rowsN - 1) - 0.5) * (d - 1.2);
                decorChairs.push({ x: lx, y: 0, z: lz, yaw: 0, m: group.matrixWorld, rot: rotY, color: accentHex });
                if (rand() < 0.55) put({ x: lx, y: 0, z: lz, yaw: 0, pose: rand() < 0.5 ? "sit" : "sitHer", cloth: S.outfit(rand), lite: true });
              }
            }
          } else {
            if (!outdoor) p.box("floorDark", w, 0.03, d, 0, 0.015, 0);
            S.barriers(p, w, d);
            var line = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.75 });
            group.add(box(w, 0.02, 0.06, line, 0, 0.03, d / 2));
            var count = Math.min(it.seats, Math.floor(w * d * 1.5), lowPower ? 160 : 520, crowdBudget);
            crowdBudget -= count;
            for (var pp = 0; pp < count; pp++) {
              // More people press towards the stage
              var px = (rand() - 0.5) * (w - 0.7);
              var pz = (Math.pow(rand(), 1.25) - 0.5) * (d - 0.8);
              var wx0 = pos.x + px * cos + pz * sin;
              var wz0 = pos.z - px * sin + pz * cos;
              var fan = dressPerson(wx0, baseY + 0.03, wz0, rand, STANDING);
              if (budget3d-- > 0) person({ x: wx0, y: baseY + 0.03, z: wz0, yaw: fan.yaw, pose: S.POSES[fan.pose], cloth: personTint.getHex(), lite: true, scale: 0.94 + rand() * 0.12, shade: rand() });
              else crowd.push(fan);
            }
          }
          topY = 1.9;
        } else if (it.kind === "wall") {
          p.box("plaster", w, 2.6, Math.max(0.2, d), 0, 1.3, 0);
          topY = 2.6;
        } else if (it.kind === "chair") {
          topY = 1;
        } else if (it.kind === "bar") {
          topY = style === "festival" ? B.foodStalls(pr, w, d) : S.bar(pr, w, d);
          if (style !== "festival") [-0.2, 0.22].forEach(function (q, i) { put({ x: q * w, y: 0, z: -d / 2 + 0.95, yaw: Math.PI, pose: i ? "standHer" : "stand", cloth: i ? 0x17181d : 0xe8e4dc, room: true }); });
          else [-0.3, -0.05, 0.2, 0.38].forEach(function (q, i) { put({ x: q * w, y: 0, z: d * 0.3, yaw: i % 2 ? 0 : 1.4, pose: i % 2 ? "standHer" : "stand", cloth: [0x8c2f2b, 0xc58a2b, 0x2f4668, 0xe8e4dc][i], room: true }); });
        } else if (it.kind === "kitchen") {
          topY = S.kitchen(pr, w, d);
          [-0.24, 0.18].forEach(function (q) { put({ x: q * w, y: 0, z: 0.05, yaw: q < 0 ? 0 : Math.PI, pose: "stand", cloth: 0xf5f3ee, room: true }); });
        } else if (it.kind === "toilet") {
          topY = S.restroom(pr, w, d, outdoor);
        } else if (it.kind === "registration") {
          S.desk(pr, w, d);
          [-0.25, 0.25].forEach(function (q, i) { put({ x: q * w, y: 0, z: -d * 0.12, yaw: Math.PI, pose: i ? "stand" : "standHer", cloth: 0x1f5c66, room: true }); });
          topY = 1.6;
        } else if (it.kind === "sound_booth" || it.kind === "camera_position") {
          topY = S.soundBooth(p, w, d);
          [-0.12, 0.12].forEach(function (q) { put({ x: q * w, y: 0.5, z: d * 0.08, yaw: 0, pose: "stand", cloth: 0x1c1d22 }); });
        } else if (it.kind === "entrance" || it.kind === "emergency_exit") {
          var isExit = it.kind === "emergency_exit";
          if (outdoor) {
            topY = isExit ? 3 : B.gate(pr, Math.min(w, 14));
            if (isExit) { pr.box("greenLight", 1.4, 0.45, 0.06, 0, 2.7, 0); pr.truss([-1.4, 0, 0], [-1.4, 2.9, 0], 0.22); pr.truss([1.4, 0, 0], [1.4, 2.9, 0], 0.22); pr.box("metal", 2.8, 0.05, 0.05, 0, 2.95, 0); }
          } else {
            var gaps = [pos.z + room.h / 2, pos.x + room.w / 2, room.w / 2 - pos.x, room.h / 2 - pos.z];
            var wallAt = gaps.indexOf(Math.min.apply(null, gaps));
            doors.push({ wall: wallAt, at: [pos.x, -pos.z, pos.z, -pos.x][wallAt], w: isExit ? 1.7 : Math.min(3, w * 0.7), exit: isExit });
            if (!isExit) {
              p.box("rug", Math.min(2.4, w * 0.5), 0.025, room.h / 2 - Math.abs(pos.z) + d / 2, 0, 0.013, (it.y > 50 ? 1 : -1) * (room.h / 2 - Math.abs(pos.z) - d / 2) / 2);
              S.stanchions(p, Math.min(2.8, w * 0.56), d);
              put({ x: Math.min(2.2, w * 0.4), y: 0, z: 0, yaw: it.y > 50 ? Math.PI : 0, pose: "standHer", cloth: 0x17181d });
            }
            topY = 1.2;
          }
        } else if (it.kind === "lighting_rig") {
          p.truss([-w / 2, 0, 0], [-w / 2, 4, 0], 0.3);
          p.truss([w / 2, 0, 0], [w / 2, 4, 0], 0.3);
          p.truss([-w / 2, 4, 0], [w / 2, 4, 0], 0.3);
          topY = 4;
        } else {
          p.box(it.bookable ? "white" : "walnut", w, 0.95, d, 0, 0.475, 0);
          p.box("oak", w + 0.06, 0.04, d + 0.06, 0, 0.97, 0);
          topY = 1;
        }

        // Invisible block that catches taps on the whole thing
        var hit = new THREE.Mesh(new THREE.BoxGeometry(Math.max(fw, w), Math.min(topY, 1.2) + baseY, Math.max(fd, d)), hitMaterial);
        hit.position.y = (Math.min(topY, 1.2) - baseY) / 2;
        hit.userData.itemId = it.id;
        group.add(hit);
        pickables.push(hit);

        if (it.selected) {
          var pick = new THREE.Mesh(new THREE.PlaneGeometry(fw * 1.7, fd * 1.7), glowMat(0xffc145, 0.6));
          pick.rotation.x = -Math.PI / 2;
          pick.position.y = 0.05;
          group.add(pick);
        }

        // Chairs
        var gap = 9;
        for (var i = 1; i < seats.length; i++) {
          gap = Math.min(gap, Math.hypot(seats[i].x - seats[i - 1].x, seats[i].z - seats[i - 1].z));
        }
        // Big venues space seats metres apart, so chairs may grow a little to stay readable
        var seatStyle = it.kind === "seating_row" ? "arena" : booth ? (style === "conference" ? "office" : "lounge")
          : style === "wedding" ? "wedding" : style === "restaurant" ? "bistro" : style === "conference" ? "office" : "banquet";
        var chairScale = Math.max(0.55, Math.min(snap.surround ? 1.35 : 1.08, gap / (seatStyle === "lounge" ? 0.86 : 0.58)));
        var lift = it.kind === "seating_row" ? 0.12 : booth ? 0.04 : 0;
        var inward = isTable || (booth && style !== "conference");
        var seatWorld = {};
        seats.forEach(function (n) {
          var wx = pos.x + n.x * cos + n.z * sin;
          var wz = pos.z - n.x * sin + n.z * cos;
          var tx = inward ? pos.x : sp.x;
          var tz = inward ? pos.z : sp.z;
          var spot = {
            x: wx, y: baseY + lift, z: wz, yaw: Math.atan2(-(tx - wx), -(tz - wz)), scale: chairScale,
            style: seatStyle, color: n.node.status === "available" ? tierColor : n.node.status === "selected" ? "#FFF3C4" : n.node.color, itemId: it.id, seatId: n.node.id
          };
          var sold = n.node.status === "sold_paid";
          if (sold) {
            spot.color = "#3B4252";
            var who = hashText(n.node.id);
            person({ x: spot.x, y: spot.y, z: spot.z, yaw: spot.yaw, scale: chairScale, pose: who % 2 ? "sit" : "sitHer", cloth: S.outfit(seeded(who)), shade: (who % 100) / 100 });
          } else if (n.node.status === "blocked") {
            spot.color = "#2A2F3B";
          }
          chairs.push(spot);
          seatWorld[n.node.id] = spot;
        });

        itemsById[it.id] = it;
        itemInfo[it.id] = {
          x: pos.x, z: pos.z, y: baseY, w: fw, d: fd, rotY: rotY, topY: topY,
          seats: seatWorld, seatList: seats.map(function (n) { return n.node.id; })
        };

        var labelY = baseY + topY + (isStage ? 0.8 + w * 0.05 : 0.9);
        if (it.kind === "stage" || it.kind === "dj_booth") {
          addLabel(it.label, "", "#F5B82E", new THREE.Vector3(pos.x, labelY, pos.z), 60, it.id);
        } else if (it.bookable && (items.length <= MAX_LABELS || it.selected) && (!isTable || tableCount <= 16 || it.selected)) {
          addLabel(it.label, it.soldOut ? it.statusLabel : formatPrice(it), accentHex,
            new THREE.Vector3(pos.x, labelY, pos.z), it.selected ? 90 : isTable ? 20 : 40, it.id);
        } else if (!it.bookable && items.length <= MAX_LABELS && it.kind !== "wall") {
          addLabel(it.label, "", "#64748B", new THREE.Vector3(pos.x, labelY, pos.z), 5, it.id);
        }
      });

      if (!outdoor) {
        var shell = B.room(style, room, stageTop, doors, tables);
        world.box(shell.floor, room.w + 1, 0.1, room.h + 1, 0, -0.05, 0);
        B.grounds(world, room, false);
        shell.walls.forEach(function (wall) { venueGroup.add(wall); walls.push(wall); });
        ceiling = shell.ceiling;
        ceilingHeight = shell.height;
        venueGroup.add(ceiling);
        if (style === "restaurant" || style === "conference" || style === "custom" || style === "hotel") {
          S.plant(world, -room.w / 2 + 0.6, room.h * 0.2, 0.8);
          S.plant(world, room.w / 2 - 0.6, -room.h * 0.22, 0.8);
        }
      }
      fit3d.flush(venueGroup, true);

      chairRefs = chairs;
      var byStyle = {};
      chairs.forEach(function (c) { (byStyle[c.style] || (byStyle[c.style] = [])).push(c); });
      Object.keys(byStyle).forEach(function (k) { chairMeshes.push(chairSet(k, byStyle[k])); });
      if (decorChairs.length) {
        chairSet(style === "wedding" ? "wedding" : "office", decorChairs.map(function (c) {
          var v = new THREE.Vector3(c.x, c.y, c.z).applyMatrix4(c.m);
          return { x: v.x, y: v.y, z: v.z, yaw: c.yaw + c.rot, scale: 1, color: c.color };
        }));
      }
      chairs.forEach(function (c) { blobs.push([c.x, c.y + 0.012, c.z, 0.5 * c.scale, 0.5 * c.scale]); });
      Object.keys(cast).forEach(function (pose) {
        // Large groups use a lighter model
        var fine = lowPower ? [] : cast[pose].filter(function (q) { return !q.lite; });
        var light = lowPower ? cast[pose] : cast[pose].filter(function (q) { return q.lite; });
        if (fine.length) peopleSet(pose, fine);
        if (light.length) peopleSet(pose, light, true);
      });
      if (crowd.length) venueGroup.add(crowdPoints(crowd, crowdMaterial(1, 0.8)));
      contactShadows(blobs);

      buildShowCrowd(items, chairs, snap.surround === "arena", sp);
      if (focus.view === "seat") seatNeighbours();
      applyLightingMood(snap.lightingMood || "concert");
      renderer.shadowMap.needsUpdate = true;
      if (focus.itemId && !itemInfo[focus.itemId]) focus = { itemId: null, seatId: null, view: "overview" };
      updateMarker();
    }

    // People for atmosphere only: the full house in the seat view, and the open arena floor
    function buildShowCrowd(items, chairs, arena, sp) {
      var rand = seeded(733);
      showCrowd = { seats: null, floor: null, guests: null, close: null, scale: chairs.length ? Math.min(1.35, chairs[0].scale) : 1 };
      var seated = chairs.filter(function (c) { return c.color !== "#3B4252"; }).map(function (c) {
        var guest = dressPerson(c.x, c.y, c.z, rand, SEATED);
        guest.yaw = c.yaw;
        return guest;
      });
      if (seated.length) {
        showCrowd.seats = crowdPoints(seated, crowdMaterial(Math.min(1.35, chairs[0].scale), 1));
        showCrowd.guests = seated;
        venueGroup.add(showCrowd.seats);
      }
      if (!arena) return;
      var a = (room.w / 2) * 1.2;
      var b = (room.h / 2) * 1.2;
      var step = lowPower ? 1.7 : 1.15;
      var boxes = items.map(function (it) { return itemInfo[it.id]; }).filter(Boolean);
      // Nobody stands between the stage and the first bookable row: that view must stay honest
      var front = items.reduce(function (z, it) {
        var info = itemInfo[it.id];
        return it.bookable && info ? Math.min(z, info.z - info.d / 2) : z;
      }, room.h);
      var people = [];
      var phones = [];
      for (var x = -a; x < a; x += step) {
        for (var z = -b; z < b; z += step) {
          var px = x + (rand() - 0.5) * step;
          var pz = z + (rand() - 0.5) * step;
          if (Math.pow(Math.abs(px) / a, 2.8) + Math.pow(Math.abs(pz) / b, 2.8) > 1 || pz < sp.z + 1) continue;
          if (pz < front && Math.abs(px) < stageSpan * 0.5) continue;
          var taken = boxes.some(function (o) {
            return Math.abs(px - o.x) < o.w / 2 + 1.1 && Math.abs(pz - o.z) < o.d / 2 + 1.1;
          });
          if (taken) continue;
          people.push(dressPerson(px, 0, pz, rand, STANDING));
          if (rand() > 0.95) phones.push({ x: px, y: 1.65, z: pz, look: rand() });
        }
      }
      showCrowd.floor = new THREE.Group();
      showCrowd.floor.add(crowdPoints(people, crowdMaterial(1.08)), crowdPoints(phones, phoneMaterial(0.3)));
      venueGroup.add(showCrowd.floor);
    }

    // The people nearest to the viewer are full models, everyone else stays a picture
    function seatNeighbours() {
      if (!showCrowd || !showCrowd.guests) return;
      if (showCrowd.close) {
        venueGroup.remove(showCrowd.close);
        showCrowd.close.children.forEach(function (m) { m.geometry.dispose(); m.material.dispose(); m.dispose(); });
      }
      var near = showCrowd.guests.map(function (g) {
        return { g: g, d: Math.hypot(g.x - eye.pos.x, g.z - eye.pos.z) };
      }).filter(function (n) { return n.d > 0.35; }).sort(function (a, b) { return a.d - b.d; });
      var limit = lowPower ? 16 : 40;
      var byPose = {};
      near.slice(0, limit).forEach(function (n) {
        personTint.setRGB(n.g.r, n.g.g, n.g.b);
        var pose = S.POSES[n.g.pose];
        (byPose[pose] || (byPose[pose] = [])).push({
          x: n.g.x, y: n.g.y, z: n.g.z, yaw: n.g.yaw, scale: showCrowd.scale, shade: n.g.look, cloth: personTint.getHex()
        });
      });
      showCrowd.close = new THREE.Group();
      Object.keys(byPose).forEach(function (pose) { showCrowd.close.add(peopleSet(pose, byPose[pose])); });
      venueGroup.add(showCrowd.close);
      showCrowd.seats.material.uniforms.near.value = near.length > limit ? near[limit].d - 0.3 : 9999;
    }

    var hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
    hitMaterial.userData.shared = true;

    function placeAll(mesh, list) {
      var dummy = new THREE.Object3D();
      list.forEach(function (c, i) {
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.y = c.yaw;
        dummy.scale.setScalar(c.scale || 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      venueGroup.add(mesh);
      return mesh;
    }

    function chairSet(style, list) {
      var mesh = new THREE.InstancedMesh(S.chair(style), S.chairMaterial(style), list.length);
      var color = new THREE.Color();
      list.forEach(function (c, i) { mesh.setColorAt(i, color.set(c.color || "#22C55E")); });
      mesh.userData.list = list;
      return placeAll(mesh, list);
    }

    // Everyone gets their own clothes, trousers and skin tone
    function peopleSet(pose, list, lite) {
      var body = S.human(pose, lite);
      var g = new THREE.BufferGeometry();
      ["position", "normal", "part", "face"].forEach(function (k) { g.setAttribute(k, body.attributes[k]); });
      var look = new Float32Array(list.length * 2);
      var mesh = new THREE.InstancedMesh(g, S.peopleMaterial(), list.length);
      var color = new THREE.Color();
      list.forEach(function (q, i) {
        look[i * 2] = q.shade || 0.4;
        look[i * 2 + 1] = ((q.shade || 0.4) * 7.31) % 1;
        mesh.setColorAt(i, color.setHex(q.cloth === undefined ? 0x2f4668 : q.cloth));
      });
      g.setAttribute("look", new THREE.InstancedBufferAttribute(look, 2));
      return placeAll(mesh, list);
    }

    // Soft dark patches where things touch the floor
    function contactShadows(list) {
      if (!list.length) return;
      var flat = new THREE.PlaneGeometry(2, 2);
      flat.rotateX(-Math.PI / 2);
      var mesh = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({
        map: glowTexture, color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
      }), list.length);
      var m = new THREE.Matrix4();
      list.forEach(function (b, i) { mesh.setMatrixAt(i, m.makeScale(b[3], 1, b[4]).setPosition(b[0], b[1], b[2])); });
      mesh.computeBoundingSphere();
      mesh.renderOrder = 1;
      venueGroup.add(mesh);
    }

    // --- Focus highlight ----------------------------------------------------------
    var pulse = [];
    var pricePanel = document.getElementById("prices");
    function updateMarker() {
      clearGroup(markerGroup);
      pulse = [];
      var info = focus.itemId ? itemInfo[focus.itemId] : null;
      if (!info || focus.view === "seat") return;
      var holder = new THREE.Group();
      holder.position.set(info.x, info.y + 0.1, info.z);
      holder.rotation.y = info.rotY;
      var w = info.w + 0.4;
      var d = info.d + 0.4;
      var edge = new THREE.MeshBasicMaterial({ color: 0xffd166, toneMapped: false });
      var t = 0.035;
      [-1, 1].forEach(function (side) {
        holder.add(box(w, t, t, edge, 0, 0.05, side * d / 2));
        holder.add(box(t, t, d, edge, side * w / 2, 0.05, 0));
      });
      var pool = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.7, d * 1.9), glowMat(0xffc145, 0.4));
      pool.rotation.x = -Math.PI / 2;
      pool.position.y = 0.06;
      holder.add(pool);
      pulse.push(pool.material);
      markerGroup.add(holder);
    }

    // --- Camera -------------------------------------------------------------------
    var orbit = {
      yaw: 0.42, pitch: 0.72, dist: 34, target: new THREE.Vector3(0, 0.6, 0),
      goalYaw: 0.42, goalPitch: 0.72, goalDist: 34, goalTarget: new THREE.Vector3(0, 0.6, 0)
    };
    var eye = { pos: new THREE.Vector3(), look: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 58 };
    var move = null;
    var shift = 0;
    var now = { pos: new THREE.Vector3(0, 40, 60), look: new THREE.Vector3(), fov: FOV };
    var goal = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: FOV };
    var lastActive = 0;

    function wake() { lastActive = performance.now(); }

    function fit(scale) {
      return room.span * scale * Math.max(1, 1.05 / Math.max(camera.aspect, 0.3));
    }

    function startMove(ms) {
      move = { pos: now.pos.clone(), look: now.look.clone(), fov: now.fov, t0: performance.now(), ms: reducedMotion ? 1 : ms };
      wake();
    }

    // Shortest turn, so the camera never spins the long way round
    function nearestYaw(to, from) {
      return from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
    }

    function setOrbit(yaw, pitch, dist, x, y, z) {
      orbit.yaw = orbit.goalYaw = nearestYaw(yaw, orbit.yaw);
      orbit.pitch = orbit.goalPitch = pitch;
      orbit.dist = orbit.goalDist = dist;
      orbit.target.set(x, y, z);
      orbit.goalTarget.copy(orbit.target);
    }

    function orbitOverview(preset) {
      var big = !!currentSnapshot.surround;
      if (preset === "top") setOrbit(0, 1.5, fit(big ? 2.2 : 1.3), 0, 0, 0);
      else if (preset === "stage") setOrbit(0, 0.3, Math.max(9, stageSpan * 1.25 * Math.max(1, 1 / camera.aspect)), stageFocus.x, stageFocus.y, stageFocus.z);
      else if (preset === "entrance") setOrbit(0, 0.34, fit(0.62), 0, 1.4, -room.h * 0.08);
      else if (currentSnapshot.surround === "arena") setOrbit(0.42, 0.76, fit(2.4), 0, 1, 0);
      else setOrbit(big ? 0.4 : 0.48, big ? 0.6 : 0.62, fit(big ? 1.5 : 1.16), 0, big ? 1 : 0.8, 0);
    }

    function eyeAt(info, seatId) {
      var ids = info.seatList;
      var seat = info.seats[seatId] || info.seats[ids[Math.floor(ids.length / 2)]];
      if (seat) eye.pos.set(seat.x, seat.y + 1.3 * Math.max(1, seat.scale), seat.z);
      else eye.pos.set(info.x, info.y + 1.75, info.z);
      eye.look.copy(stageFocus);
      eye.yaw = 0;
      eye.pitch = 0;
      eye.fov = Math.min(72, 58 * Math.max(1, 1 / camera.aspect));
    }

    function applyFocus(next) {
      var info = next && next.itemId ? itemInfo[next.itemId] : null;
      var leaving = focus.view !== "overview";
      if (!info || next.view === "overview") {
        focus = { itemId: null, seatId: null, view: "overview" };
        if (leaving) { orbitOverview("isometric"); startMove(1100); }
      } else if (next.view === "seat") {
        focus = { itemId: next.itemId, seatId: next.seatId || null, view: "seat" };
        eyeAt(info, next.seatId);
        seatNeighbours();
        startMove(1500);
      } else {
        focus = { itemId: next.itemId, seatId: null, view: "section" };
        var yaw = Math.atan2(info.x - stageFocus.x, info.z - stageFocus.z);
        var dist = Math.max(7, Math.max(info.w, info.d * 1.3) * 1.45) * Math.max(1, 0.95 / camera.aspect);
        setOrbit(yaw, 0.56, Math.min(dist, fit(1.1)), info.x, info.y + 0.8, info.z);
        startMove(1200);
      }
      updateMarker();
      wake();
    }

    function setCameraPreset(preset, targetItemId) {
      if (preset === "seat_sightline") {
        var items = currentSnapshot.items || [];
        var picked = items.find(function (x) { return x.id === targetItemId; }) ||
          items.find(function (x) { return x.selected; }) ||
          items.find(function (x) { return x.bookable; });
        if (picked) applyFocus({ itemId: picked.id, seatId: null, view: "seat" });
        return;
      }
      focus = { itemId: null, seatId: null, view: "overview" };
      updateMarker();
      orbitOverview(preset);
      startMove(1100);
    }

    var tmpA = new THREE.Vector3();
    var tmpB = new THREE.Vector3();
    var UP = new THREE.Vector3(0, 1, 0);

    function updateCamera() {
      if (focus.view === "seat") {
        goal.pos.copy(eye.pos);
        tmpA.copy(eye.look).sub(eye.pos);
        tmpA.applyAxisAngle(UP, eye.yaw);
        tmpB.crossVectors(tmpA, UP).normalize();
        tmpA.applyAxisAngle(tmpB, eye.pitch);
        goal.look.copy(eye.pos).add(tmpA);
        goal.fov = eye.fov;
      } else {
        var e = 0.16;
        orbit.yaw += (orbit.goalYaw - orbit.yaw) * e;
        orbit.pitch += (orbit.goalPitch - orbit.pitch) * e;
        orbit.dist += (orbit.goalDist - orbit.dist) * e;
        orbit.target.lerp(orbit.goalTarget, e);
        goal.pos.set(
          orbit.target.x + Math.sin(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist,
          orbit.target.y + Math.sin(orbit.pitch) * orbit.dist,
          orbit.target.z + Math.cos(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist
        );
        goal.look.copy(orbit.target);
        goal.fov = FOV;
      }
      if (move) {
        var t = Math.min(1, (performance.now() - move.t0) / move.ms);
        var k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        now.pos.lerpVectors(move.pos, goal.pos, k);
        now.look.lerpVectors(move.look, goal.look, k);
        now.fov = move.fov + (goal.fov - move.fov) * k;
        if (t >= 1) move = null;
        wake();
      } else {
        now.pos.copy(goal.pos);
        now.look.copy(goal.look);
        now.fov = goal.fov;
      }
      // Lift the subject above the details card while something is focused
      var wantShift = focus.view === "section" ? 0.13 : focus.view === "seat" ? 0.1 : 0;
      shift += (wantShift - shift) * 0.12;
      camera.position.copy(now.pos);
      camera.fov = now.fov;
      camera.lookAt(now.look);
      camera.setViewOffset(viewW, viewH, 0, shift * viewH, viewW, viewH);
      camera.updateMatrixWorld();
    }

    // Hide whatever stands between an outside camera and the room
    function updateOcclusion() {
      var cx = camera.position.x;
      var cz = camera.position.z;
      walls.forEach(function (wall) {
        var dir = wall.userData.dir;
        wall.visible = cx * dir[0] < room.w / 2 && cz * dir[1] < room.h / 2;
      });
      if (ceiling) {
        ceiling.visible = camera.position.y < ceilingHeight - 0.2 && Math.abs(cx) < room.w / 2 + 0.4 && Math.abs(cz) < room.h / 2 + 0.4;
      }
      if (cityGroup) cityGroup.visible = camera.position.y > room.span * 0.4;
      if (showCrowd) {
        if (showCrowd.seats) showCrowd.seats.visible = focus.view === "seat";
        if (showCrowd.close) showCrowd.close.visible = focus.view === "seat";
        if (showCrowd.floor) showCrowd.floor.visible = focus.view !== "section";
      }
      if (!sectors.length) return;
      var dist = Math.hypot(cx, cz);
      var blocked = false;
      if (dist > rimRadius * 0.85) {
        var atRim = now.look.y + (camera.position.y - now.look.y) * (rimRadius / dist);
        blocked = atRim < rimHeight * 1.25;
      }
      sectors.forEach(function (s) {
        var dir = s.userData.dir;
        s.visible = !(blocked && (dir[0] * cx + dir[1] * cz) / dist > 0.45);
      });
    }

    var TOP_BAR = 46;
    function updateLabels() {
      var taken = labelRects = [];
      var unit = 2 * Math.tan((camera.fov * Math.PI) / 360);
      labels.sort(function (a, b) { return b.priority - a.priority; });
      labels.forEach(function (l) {
        var s = l.sprite;
        s.visible = false;
        if (focus.view === "seat") return;
        if (focus.view === "section" && l.itemId === focus.itemId) return;
        tmpA.copy(s.position).project(camera);
        if (tmpA.z > 1 || Math.abs(tmpA.x) > 1.1 || Math.abs(tmpA.y) > 1.1) return;
        var pxW = l.w * 0.36;
        var pxH = l.h * 0.36;
        var x = (tmpA.x * viewW) / 2;
        var y = (tmpA.y * viewH) / 2;
        // Slide labels out from under the camera buttons along the top edge
        var under = Math.max(0, y + pxH / 2 - (viewH / 2 - TOP_BAR));
        y -= under;
        s.center.set(0.5, 0.5 + under / pxH);
        var clash = taken.some(function (r) {
          return Math.abs(r.x - x) < (r.w + pxW) / 2 + 3 && Math.abs(r.y - y) < (r.h + pxH) / 2 + 3;
        });
        if (clash) return;
        taken.push({ x: x, y: y, w: pxW, h: pxH, itemId: l.itemId });
        var depth = tmpB.copy(s.position).sub(camera.position).dot(camera.getWorldDirection(tmpA));
        s.scale.set((pxW / viewH) * unit * depth, (pxH / viewH) * unit * depth, 1);
        s.visible = true;
      });
    }

    // --- Input ----------------------------------------------------------------------
    var pointers = new Map();
    var dragStart = null;
    var lastPinch = null;
    var raycaster = new THREE.Raycaster();
    var ndc = new THREE.Vector2();

    function nearestOnScreen(list, px, py, limit) {
      var best = null;
      var bestD = limit;
      list.forEach(function (c) {
        tmpA.set(c.x, c.y + 0.5, c.z).project(camera);
        if (tmpA.z > 1) return;
        var dd = Math.hypot(((tmpA.x + 1) * viewW) / 2 - px, ((1 - tmpA.y) * viewH) / 2 - py);
        if (dd < bestD) { bestD = dd; best = c; }
      });
      return best;
    }

    function handleTap(e) {
      var rect = canvas.getBoundingClientRect();
      var px = e.clientX - rect.left;
      var py = e.clientY - rect.top;
      if (focus.view === "seat") return;
      if (focus.view === "section") {
        var own = chairRefs.filter(function (c) { return c.itemId === focus.itemId; });
        var seat = nearestOnScreen(own, px, py, 26);
        if (seat) {
          emitToHost({ type: "SEAT_SELECTED", itemId: seat.itemId, seatId: seat.seatId });
          return;
        }
      }
      var tag = labelRects.find(function (r) {
        return Math.abs(px - viewW / 2 - r.x) < r.w / 2 && Math.abs(viewH / 2 - py - r.y) < r.h / 2;
      });
      if (tag && itemsById[tag.itemId] && itemsById[tag.itemId].bookable) {
        emitToHost({ type: "ITEM_SELECTED", itemId: tag.itemId });
        return;
      }
      ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      var hits = raycaster.intersectObjects(pickables.concat(chairMeshes), false);
      var id = null;
      if (hits.length) {
        id = hits[0].object.userData.list ? hits[0].object.userData.list[hits[0].instanceId].itemId : hits[0].object.userData.itemId;
      } else {
        var near = nearestOnScreen(chairRefs, px, py, 18);
        if (near) id = near.itemId;
      }
      if (id) emitToHost({ type: "ITEM_SELECTED", itemId: id });
    }

    canvas.addEventListener("pointerdown", function (e) {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragStart = pointers.size === 1 ? { x: e.clientX, y: e.clientY, moved: false } : null;
      wake();
    });

    function zoomBy(factor) {
      if (focus.view === "seat") eye.fov = Math.max(24, Math.min(80, eye.fov * factor));
      else orbit.goalDist = Math.max(4, Math.min(fit(3), orbit.goalDist * factor));
      wake();
    }

    canvas.addEventListener("pointermove", function (e) {
      if (!pointers.has(e.pointerId)) return;
      var prev = pointers.get(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      wake();
      if (pointers.size === 1 && dragStart) {
        if (!dragStart.moved && Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) <= 6) return;
        dragStart.moved = true;
        var dx = e.clientX - prev.x;
        var dy = e.clientY - prev.y;
        if (focus.view === "seat") {
          eye.yaw += dx * 0.0035;
          eye.pitch = Math.max(-0.6, Math.min(0.7, eye.pitch + dy * 0.0035));
        } else {
          orbit.goalYaw -= dx * 0.008;
          orbit.goalPitch = Math.max(0.1, Math.min(1.5, orbit.goalPitch + dy * 0.007));
        }
      } else if (pointers.size === 2) {
        var pts = Array.from(pointers.values());
        var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (lastPinch !== null) zoomBy(lastPinch / Math.max(dist, 10));
        lastPinch = dist;
      }
    });

    function release(e, tapped) {
      if (!pointers.has(e.pointerId)) return;
      if (tapped && pointers.size === 1 && dragStart && !dragStart.moved) handleTap(e);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinch = null;
      if (pointers.size === 0) dragStart = null;
    }
    canvas.addEventListener("pointerup", function (e) { release(e, true); });
    canvas.addEventListener("pointercancel", function (e) { release(e, false); });
    canvas.addEventListener("wheel", function (e) {
      e.preventDefault();
      zoomBy(Math.exp(e.deltaY * 0.001));
    }, { passive: false });

    var viewW = 320;
    var viewH = 320;
    function resize() {
      viewW = Math.max(1, window.innerWidth || 320);
      viewH = Math.max(1, window.innerHeight || 320);
      camera.aspect = viewW / viewH;
      renderer.setSize(viewW, viewH, false);
      wake();
    }
    // Keep whichever view is open and only rescale its distance to the new shape
    window.addEventListener("resize", function () {
      if (window.innerWidth === viewW && window.innerHeight === viewH) return;
      var before = fit(1);
      resize();
      orbit.dist *= fit(1) / before;
      orbit.goalDist *= fit(1) / before;
    });
    resize();

    // --- Loop: full rate while something moves, gentle rate when idle ----------------
    var slowFrames = 0;
    var lastTick = 0;
    var lastDraw = 0;
    var tick = 0;

    function degrade() {
      degraded = true;
      renderer.setPixelRatio(1);
      renderer.setSize(viewW, viewH, false);
      renderer.shadowMap.enabled = false;
      scene.traverse(function (n) { if (n.material && n.material.needsUpdate !== undefined) n.material.needsUpdate = true; });
    }

    function frame(t) {
      requestAnimationFrame(frame);
      if (document.hidden || preparing) return;
      var delta = t - lastTick;
      lastTick = t;
      var active = t - lastActive < 1500;
      if (!degraded && active && delta < 250) {
        slowFrames = delta > 42 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
        if (slowFrames > 45) degrade();
      }
      if (!active && t - lastDraw < (reducedMotion ? 500 : 40)) return;
      lastDraw = t;
      if (!shown) {
        shown = true;
        startMove(1900);
        draw(performance.now());
        emitToHost({ type: "SCENE_READY", engine: "three" });
        return;
      }
      draw(t);
    }

    // The graphics driver prepares materials in the background; drawing waits for it so the
    // page never freezes. Give up waiting after a while and let the first frame finish the job.
    var preparing = false;
    var shown = false;
    var prepareRun = 0;
    function prepare() {
      if (!renderer.compileAsync) return;
      var run = ++prepareRun;
      preparing = true;
      function done() { if (run === prepareRun) preparing = false; }
      renderer.compileAsync(scene, camera).then(done, done);
      setTimeout(done, 9000);
    }

    function draw(t) {
      var secs = reducedMotion ? 0 : t / 1000;
      clock.value = secs;
      beams.forEach(function (b, i) {
        b.mesh.visible = !degraded || i % 2 === 0;
        b.mesh.rotation.set(b.baseX + Math.sin(secs * 0.5 + b.phase) * b.swing, 0, b.baseZ + Math.sin(secs * 0.37 + b.phase * 1.3) * b.swing);
      });
      pulse.forEach(function (m) { m.opacity = 0.42 + Math.sin(secs * 3) * 0.12; });
      // House lights come up while someone is choosing a seat
      var lift = focus.view === "section" ? 1.9 : 1;
      hemi.intensity += (moodNow.hemi * lift - hemi.intensity) * 0.08;
      updateCamera();
      pointScale.value = (viewH * renderer.getPixelRatio() * 0.5) / Math.tan((camera.fov * Math.PI) / 360);
      pricePanel.style.opacity = focus.view === "overview" ? 1 : 0;
      updateOcclusion();
      if (tick++ % 3 === 0 || move) updateLabels();
      renderer.render(scene, camera);
    }

    var venueKey = currentSnapshot.venueKey;
    rebuildScene(currentSnapshot);
    orbitOverview("isometric");
    now.pos.set(Math.sin(0.9) * fit(1.9), fit(1.5), Math.cos(0.9) * fit(1.9));
    now.look.set(0, 0, 0);
    prepare();
    requestAnimationFrame(frame);

    activeEngine = {
      syncLayout: function (snap) {
        rebuildScene(snap);
        // A different venue has its own size, so frame it afresh instead of keeping the old camera
        if (snap.venueKey !== venueKey) {
          venueKey = snap.venueKey;
          setCameraPreset("isometric");
        }
        wake();
      },
      setCamera: setCameraPreset,
      setLighting: function (mood) { applyLightingMood(mood); wake(); },
      setFocus: applyFocus,
      // Lets automated checks find where something is on screen
      locate: function (itemId, seatId) {
        var info = itemInfo[itemId];
        if (!info) return null;
        var s = seatId ? info.seats[seatId] : null;
        var v = s ? new THREE.Vector3(s.x, s.y + 0.5, s.z) : new THREE.Vector3(info.x, info.y + 0.1, info.z);
        v.project(camera);
        return { x: ((v.x + 1) * viewW) / 2, y: ((1 - v.y) * viewH) / 2 };
      },
      stats: function () {
        return {
          view: focus.view, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
          geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
          moving: !!move || !shown, ready: shown, programs: renderer.info.programs.length, chairs: chairRefs.length, points: renderer.info.render.points, stands: sectors.length, degraded: degraded
        };
      }
    };
    window.__EVENTIS_3D_ENGINE = activeEngine;
    return true;
  }

  // ---------------------------------------------------------------------------
  // Engine B: Offline Zero-CDN True-3D Projected Canvas Fallback
  // ---------------------------------------------------------------------------
  function startOfflineCanvas3D() {
    var canvas = document.getElementById("sceneCanvas");
    var ctx = canvas.getContext("2d");
    var state = { yaw: 0.52, pitch: 0.68, zoom: 1.05, hitBoxes: [], focusId: null };
    var venueKey = currentSnapshot.venueKey;

    function project(x, y, z, w, h) {
      var cy = Math.cos(state.yaw), sy = Math.sin(state.yaw);
      var cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
      var rx = x * cy - z * sy;
      var rz = x * sy + z * cy;
      var ry = y * cp - rz * sp;
      var depth = y * sp + rz * cp + 150;
      var fov = (Math.min(w, h) * 1.15 * state.zoom) / Math.max(depth, 20);
      return { sx: w / 2 + rx * fov, sy: h / 2 - ry * fov, depth: depth, scale: fov };
    }

    function drawBox(cx, cy, cz, bw, bh, bd, topCol, sideCol, strokeCol, w, h) {
      var hw = bw / 2, hd = bd / 2;
      var pts = [
        project(cx - hw, cy, cz - hd, w, h),
        project(cx + hw, cy, cz - hd, w, h),
        project(cx + hw, cy, cz + hd, w, h),
        project(cx - hw, cy, cz + hd, w, h),
        project(cx - hw, cy + bh, cz - hd, w, h),
        project(cx + hw, cy + bh, cz - hd, w, h),
        project(cx + hw, cy + bh, cz + hd, w, h),
        project(cx - hw, cy + bh, cz + hd, w, h)
      ];
      // Side walls
      ctx.fillStyle = sideCol;
      for (var f = 0; f < 4; f++) {
        var n = (f + 1) % 4;
        ctx.beginPath();
        ctx.moveTo(pts[f].sx, pts[f].sy);
        ctx.lineTo(pts[n].sx, pts[n].sy);
        ctx.lineTo(pts[n + 4].sx, pts[n + 4].sy);
        ctx.lineTo(pts[f + 4].sx, pts[f + 4].sy);
        ctx.closePath();
        ctx.fill();
      }
      // Top face
      ctx.fillStyle = topCol;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pts[4].sx, pts[4].sy);
      ctx.lineTo(pts[5].sx, pts[5].sy);
      ctx.lineTo(pts[6].sx, pts[6].sy);
      ctx.lineTo(pts[7].sx, pts[7].sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      var minX = Math.min(pts[4].sx, pts[5].sx, pts[6].sx, pts[7].sx);
      var maxX = Math.max(pts[4].sx, pts[5].sx, pts[6].sx, pts[7].sx);
      var minY = Math.min(pts[4].sy, pts[5].sy, pts[6].sy, pts[7].sy);
      var maxY = Math.max(pts[4].sy, pts[5].sy, pts[6].sy, pts[7].sy);
      return { minX: minX, maxX: maxX, minY: minY, maxY: maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
    }

    function render() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = window.innerWidth || 320;
      var h = window.innerHeight || 320;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = currentSnapshot.lightingMood === "daylight" ? "#161b26" : "#09090d";
      ctx.fillRect(0, 0, w, h);

      // Floor slab
      drawBox(0, -2, 0, 96, 2, 96, "#13131b", "#09090d", "rgba(245,184,46,0.3)", w, h);

      var items = (currentSnapshot.items || []).slice();
      var enriched = items.map(function (it) {
        var p = project(it.x - 50, (it.elevation || 0) * 3, it.y - 50, w, h);
        return { it: it, depth: p.depth };
      });
      enriched.sort(function (a, b) { return b.depth - a.depth; });

      state.hitBoxes = [];
      for (var i = 0; i < enriched.length; i++) {
        var it = enriched[i].it;
        var picked = it.selected || it.id === state.focusId;
        var bh = it.kind === "stage" || it.kind === "dj_booth" ? 6.5 : (it.bookable ? 4.0 : 3.0);
        var by = (it.elevation || 0) * 2.2;
        var topCol = picked ? "#F5B82E" : (it.kind === "stage" ? "#3b2c12" : "#1c1f2b");
        var sideCol = picked ? "#9a6c10" : "#101219";
        var bounds = drawBox(it.x - 50, by, it.y - 50, it.width, bh, it.height, topCol, sideCol, it.statusColor || "#64748B", w, h);
        state.hitBoxes.push({ itemId: it.id, bounds: bounds });

        ctx.fillStyle = picked ? "#141108" : "#FFFFFF";
        ctx.font = "bold 10px -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(it.label || "").slice(0, 12), bounds.cx, bounds.cy + 3);
      }
    }

    var drag = null;
    canvas.addEventListener("pointerdown", function (e) {
      drag = { x: e.clientX, y: e.clientY, moved: false };
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x;
      var dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      state.yaw -= dx * 0.01;
      state.pitch = Math.max(0.18, Math.min(1.45, state.pitch + dy * 0.008));
      drag.x = e.clientX;
      drag.y = e.clientY;
      render();
    });
    canvas.addEventListener("pointerup", function (e) {
      if (drag && !drag.moved) {
        var rect = canvas.getBoundingClientRect();
        var mx = e.clientX - rect.left;
        var my = e.clientY - rect.top;
        for (var i = state.hitBoxes.length - 1; i >= 0; i--) {
          var b = state.hitBoxes[i].bounds;
          if (mx >= b.minX && mx <= b.maxX && my >= b.minY && my <= b.maxY) {
            emitToHost({ type: "ITEM_SELECTED", itemId: state.hitBoxes[i].itemId });
            break;
          }
        }
      }
      drag = null;
    });
    canvas.addEventListener("wheel", function (e) {
      e.preventDefault();
      state.zoom = Math.max(0.55, Math.min(2.6, state.zoom - e.deltaY * 0.001));
      render();
    }, { passive: false });
    window.addEventListener("resize", render);

    activeEngine = {
      syncLayout: function (snap) {
        if (snap.venueKey !== venueKey) {
          venueKey = snap.venueKey;
          state.yaw = 0.52; state.pitch = 0.68; state.zoom = 1.05; state.focusId = null;
        }
        render();
      },
      setCamera: function (preset) {
        if (preset === "top") { state.yaw = 0; state.pitch = 1.45; state.zoom = 1.0; }
        else if (preset === "stage") { state.yaw = Math.PI; state.pitch = 0.45; state.zoom = 1.15; }
        else if (preset === "entrance") { state.yaw = 0; state.pitch = 0.35; state.zoom = 1.15; }
        else if (preset === "seat_sightline") { state.yaw = 0.12; state.pitch = 0.22; state.zoom = 1.55; }
        else { state.yaw = 0.52; state.pitch = 0.68; state.zoom = 1.05; }
        render();
      },
      setLighting: function () { render(); },
      setFocus: function (next) { state.focusId = next.itemId; render(); }
    };
    render();
    emitToHost({ type: "SCENE_READY", engine: "canvas3d" });
  }

  function startFallback() {
    // A canvas that has held a WebGL context cannot give a 2D one, so swap in a fresh element
    var old = document.getElementById("sceneCanvas");
    old.parentNode.replaceChild(old.cloneNode(false), old);
    startOfflineCanvas3D();
  }

  var started = false;
  try {
    started = startThreeEngine();
  } catch (e) {
    activeEngine = null;
  }
  if (!started) startFallback();
})();
</script>
</body>
</html>`;
}
