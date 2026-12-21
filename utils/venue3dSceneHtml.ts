import type { Venue3DSceneSnapshot } from "@/utils/venue3dProtocol";

/**
 * Generates a self-contained HTML5 document hosting the Eventis Interactive 3D Venue Visualizer.
 *
 * - Primary engine: Hardware-accelerated Three.js WebGL with procedural tables, instanced chairs,
 *   raised VIP booths, truss stages with spotlight cones, walls, orbit/zoom/pan camera presets,
 *   seat sightline preview, and 3D raycast selection.
 * - Automatic offline fallback: Pure-JS 3D perspective engine if offline or WebGL is unavailable,
 *   supporting the exact same orbit/zoom/camera-preset/picking protocol.
 */
export function buildVenue3DSceneHtml(initialSnapshot: Venue3DSceneSnapshot): string {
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
  #hud {
    position: absolute; left: 10px; bottom: 10px; pointer-events: none;
    background: rgba(12,12,18,0.72); border: 1px solid rgba(255,255,255,0.12);
    border-radius: 999px; padding: 4px 10px; color: rgba(255,255,255,0.78);
    font-size: 11px; font-weight: 600; letter-spacing: 0.2px;
  }
</style>
</head>
<body>
<div id="root">
  <canvas id="sceneCanvas"></canvas>
  <div id="hud">Drag to orbit · Pinch/Scroll to zoom · Tap table to select</div>
</div>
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
      }
    } catch (e) {}
  }

  window.__EVENTIS_3D_RECEIVE = handleHostMessage;
  window.addEventListener("message", function (ev) { handleHostMessage(ev.data); });
  document.addEventListener("message", function (ev) { handleHostMessage(ev.data); });

  // ---------------------------------------------------------------------------
  // Engine A: Hardware-accelerated Three.js WebGL Venue Visualizer
  // ---------------------------------------------------------------------------
  function startThreeEngine() {
    var THREE = window.THREE;
    var canvas = document.getElementById("sceneCanvas");
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
    } catch (e) {
      return false;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x09090d);
    scene.fog = new THREE.FogExp2(0x09090d, 0.011);

    var camera = new THREE.PerspectiveCamera(46, 1, 0.2, 260);
    var camState = {
      yaw: 0.42,
      pitch: 0.72,
      dist: 34,
      target: new THREE.Vector3(0, 0.6, 0),
      goalYaw: 0.42,
      goalPitch: 0.72,
      goalDist: 34,
      goalTarget: new THREE.Vector3(0, 0.6, 0)
    };

    // Lights
    var hemiLight = new THREE.HemisphereLight(0xfef3c7, 0x111827, 0.75);
    scene.add(hemiLight);
    var keyLight = new THREE.DirectionalLight(0xfff4d6, 1.15);
    keyLight.position.set(16, 28, 18);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);
    var stageSpotA = new THREE.SpotLight(0xf5b82e, 2.4, 70, Math.PI / 4, 0.55, 1.2);
    stageSpotA.position.set(-8, 14, -12);
    scene.add(stageSpotA);
    var stageSpotB = new THREE.SpotLight(0x8b5cf6, 1.8, 70, Math.PI / 4, 0.6, 1.2);
    stageSpotB.position.set(8, 14, -12);
    scene.add(stageSpotB);

    var venueGroup = new THREE.Group();
    scene.add(venueGroup);
    var pickables = [];

    function applyLightingMood(mood) {
      if (mood === "daylight") {
        scene.background.setHex(0x161b26);
        scene.fog.color.setHex(0x161b26);
        hemiLight.intensity = 1.35;
        keyLight.intensity = 1.4;
        stageSpotA.intensity = 0.8;
        stageSpotB.intensity = 0.4;
      } else if (mood === "gala") {
        scene.background.setHex(0x100d0b);
        scene.fog.color.setHex(0x100d0b);
        hemiLight.intensity = 0.95;
        keyLight.color.setHex(0xffe7b8);
        keyLight.intensity = 1.25;
        stageSpotA.color.setHex(0xf5b82e);
        stageSpotA.intensity = 2.0;
        stageSpotB.color.setHex(0xfb923c);
        stageSpotB.intensity = 1.5;
      } else {
        scene.background.setHex(0x09090d);
        scene.fog.color.setHex(0x09090d);
        hemiLight.intensity = 0.72;
        keyLight.color.setHex(0xfff4d6);
        keyLight.intensity = 1.05;
        stageSpotA.color.setHex(0xf5b82e);
        stageSpotA.intensity = 2.6;
        stageSpotB.color.setHex(0x8b5cf6);
        stageSpotB.intensity = 2.0;
      }
    }

    function makeLabelSprite(text, accentColor) {
      var c = document.createElement("canvas");
      c.width = 256;
      c.height = 64;
      var ctx = c.getContext("2d");
      ctx.fillStyle = "rgba(10,10,16,0.82)";
      ctx.strokeStyle = accentColor || "#F5B82E";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(6, 8, 244, 48, 22);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 24px -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(text || "").slice(0, 18), 128, 33);
      var tex = new THREE.CanvasTexture(c);
      var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
      var sp = new THREE.Sprite(mat);
      sp.scale.set(3.2, 0.8, 1);
      return sp;
    }

    function toWorld(nx, ny, roomW, roomH) {
      return {
        x: ((nx - 50) / 100) * roomW,
        z: ((ny - 50) / 100) * roomH
      };
    }

    function disposeGroup(grp) {
      while (grp.children.length > 0) {
        var child = grp.children[0];
        grp.remove(child);
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (Array.isArray(child.material)) child.material.forEach(function (m) { m.dispose(); });
          else {
            if (child.material.map) child.material.map.dispose();
            child.material.dispose();
          }
        }
      }
    }

    function rebuildScene(snap) {
      disposeGroup(venueGroup);
      pickables = [];

      var roomW = Math.max(12, Math.min(72, snap.widthMeters || 24));
      var roomH = Math.max(12, Math.min(72, snap.heightMeters || 20));
      applyLightingMood(snap.lightingMood || "concert");

      // Floor slab
      var floorGeo = new THREE.BoxGeometry(roomW + 1.2, 0.4, roomH + 1.2);
      var floorMat = new THREE.MeshStandardMaterial({ color: 0x13131b, roughness: 0.78, metalness: 0.12 });
      var floor = new THREE.Mesh(floorGeo, floorMat);
      floor.position.y = -0.2;
      floor.receiveShadow = true;
      venueGroup.add(floor);

      // Subtle architectural grid
      var grid = new THREE.GridHelper(Math.max(roomW, roomH), 16, 0x2a2a38, 0x1c1c26);
      grid.position.y = 0.02;
      venueGroup.add(grid);

      // Low perimeter venue walls (transparent front wall for clear sightline)
      var wallMat = new THREE.MeshStandardMaterial({ color: 0x1d1d29, roughness: 0.85, metalness: 0.15 });
      var wallH = 3.2;
      var backWall = new THREE.Mesh(new THREE.BoxGeometry(roomW + 0.8, wallH, 0.35), wallMat);
      backWall.position.set(0, wallH / 2, -roomH / 2 - 0.25);
      venueGroup.add(backWall);

      var leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.35, wallH * 0.65, roomH + 0.8), wallMat);
      leftWall.position.set(-roomW / 2 - 0.25, wallH * 0.325, 0);
      venueGroup.add(leftWall);

      var rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.35, wallH * 0.65, roomH + 0.8), wallMat);
      rightWall.position.set(roomW / 2 + 0.25, wallH * 0.325, 0);
      venueGroup.add(rightWall);

      // Collect all individual chairs for fast InstancedMesh rendering
      var chairTransforms = [];
      var chairColors = [];

      var items = snap.items || [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var pos = toWorld(it.x, it.y, roomW, roomH);
        var w = Math.max(0.7, (it.width / 100) * roomW);
        var d = Math.max(0.7, (it.height / 100) * roomH);
        var rotY = -((it.rotation || 0) * Math.PI) / 180;
        var baseY = (it.elevation || 0) * 0.45;
        var accentHex = new THREE.Color(it.selected ? "#F5B82E" : (it.statusColor || "#22C55E"));

        var itemGrp = new THREE.Group();
        itemGrp.position.set(pos.x, baseY, pos.z);
        itemGrp.rotation.y = rotY;
        itemGrp.userData = { itemId: it.id };

        var tagMesh = function (mesh) {
          mesh.userData = { itemId: it.id };
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          pickables.push(mesh);
          return mesh;
        };

        if (it.kind === "stage" || it.kind === "platform" || it.kind === "dj_booth") {
          var stH = it.kind === "platform" ? 0.6 : 1.15;
          var deck = tagMesh(new THREE.Mesh(
            new THREE.BoxGeometry(w, stH, d),
            new THREE.MeshStandardMaterial({ color: 0x1e1912, roughness: 0.5, metalness: 0.35 })
          ));
          deck.position.y = stH / 2;
          itemGrp.add(deck);

          // Glowing front stage rim
          var rim = new THREE.Mesh(
            new THREE.BoxGeometry(w + 0.08, 0.12, 0.12),
            new THREE.MeshBasicMaterial({ color: 0xf5b82e })
          );
          rim.position.set(0, stH, d / 2);
          itemGrp.add(rim);

          // Stage truss backdrop + light cones
          if (it.kind === "stage") {
            var screen = new THREE.Mesh(
              new THREE.BoxGeometry(w * 0.72, 2.3, 0.16),
              new THREE.MeshStandardMaterial({ color: 0x171426, emissive: 0x3b2a68, emissiveIntensity: 0.7 })
            );
            screen.position.set(0, stH + 1.25, -d / 2 + 0.2);
            itemGrp.add(screen);

            var coneGeo = new THREE.ConeGeometry(1.4, 4.2, 16, 1, true);
            var coneMat = new THREE.MeshBasicMaterial({
              color: 0xf5b82e, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false
            });
            [-w * 0.28, w * 0.28].forEach(function (lx) {
              var cone = new THREE.Mesh(coneGeo, coneMat);
              cone.position.set(lx, stH + 2.2, 0.3);
              cone.rotation.x = 0.25;
              itemGrp.add(cone);
            });
          }
          var sp = makeLabelSprite(it.label, "#F5B82E");
          sp.position.set(0, stH + (it.kind === "stage" ? 3.0 : 1.3), 0);
          itemGrp.add(sp);
        } else if (it.kind === "dance_floor") {
          var df = tagMesh(new THREE.Mesh(
            new THREE.BoxGeometry(w, 0.08, d),
            new THREE.MeshStandardMaterial({ color: 0x181528, emissive: 0x2e1f5e, emissiveIntensity: 0.4, roughness: 0.25 })
          ));
          df.position.y = 0.04;
          itemGrp.add(df);
        } else if (it.kind === "round_table") {
          var radius = Math.min(w, d) / 2;
          var leg = new THREE.Mesh(
            new THREE.CylinderGeometry(radius * 0.14, radius * 0.28, 0.76, 12),
            new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 })
          );
          leg.position.y = 0.38;
          itemGrp.add(leg);

          var top = tagMesh(new THREE.Mesh(
            new THREE.CylinderGeometry(radius, radius * 0.96, 0.12, 24),
            new THREE.MeshStandardMaterial({
              color: it.selected ? 0xf5b82e : (it.soldOut ? 0x334155 : 0x1f2433),
              emissive: accentHex,
              emissiveIntensity: it.selected ? 0.38 : 0.14,
              roughness: 0.38,
              metalness: 0.25
            })
          ));
          top.position.y = 0.78;
          itemGrp.add(top);

          var ring = new THREE.Mesh(
            new THREE.TorusGeometry(radius + 0.06, 0.04, 8, 28),
            new THREE.MeshBasicMaterial({ color: accentHex })
          );
          ring.rotation.x = Math.PI / 2;
          ring.position.y = 0.85;
          itemGrp.add(ring);

          if (it.selected || items.length <= 28) {
            var spT = makeLabelSprite(it.label + " · " + (it.soldOut ? it.statusLabel : it.availableSeats + "p"), it.statusColor);
            spT.position.set(0, 1.65, 0);
            itemGrp.add(spT);
          }
        } else if (it.kind === "square_table" || it.kind === "rect_table" || it.kind === "conference_table") {
          var tblTop = tagMesh(new THREE.Mesh(
            new THREE.BoxGeometry(w, 0.12, d),
            new THREE.MeshStandardMaterial({
              color: it.selected ? 0xf5b82e : (it.soldOut ? 0x334155 : 0x222738),
              emissive: accentHex,
              emissiveIntensity: it.selected ? 0.35 : 0.12,
              roughness: 0.42
            })
          ));
          tblTop.position.y = 0.78;
          itemGrp.add(tblTop);

          var base = new THREE.Mesh(
            new THREE.BoxGeometry(w * 0.55, 0.72, d * 0.55),
            new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5 })
          );
          base.position.y = 0.36;
          itemGrp.add(base);
        } else if (it.kind === "vip_booth" || it.kind === "vvip_section") {
          var deckVip = tagMesh(new THREE.Mesh(
            new THREE.BoxGeometry(w, 0.26, d),
            new THREE.MeshStandardMaterial({
              color: it.selected ? 0xf5b82e : 0x241c14,
              emissive: accentHex,
              emissiveIntensity: it.selected ? 0.32 : 0.14,
              roughness: 0.55
            })
          ));
          deckVip.position.y = 0.13;
          itemGrp.add(deckVip);

          // U-shape plush sofa backrest
          var sofaMat = new THREE.MeshStandardMaterial({ color: it.selected ? 0xfde047 : 0x3f2e1d, roughness: 0.7 });
          var backSofa = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.78, 0.36), sofaMat);
          backSofa.position.set(0, 0.65, d / 2 - 0.25);
          itemGrp.add(backSofa);
          var leftSofa = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, d * 0.72), sofaMat);
          leftSofa.position.set(-w / 2 + 0.25, 0.65, 0.08);
          itemGrp.add(leftSofa);
          var rightSofa = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, d * 0.72), sofaMat);
          rightSofa.position.set(w / 2 - 0.25, 0.65, 0.08);
          itemGrp.add(rightSofa);

          var spV = makeLabelSprite(it.label, it.statusColor);
          spV.position.set(0, 1.75, 0);
          itemGrp.add(spV);
        } else if (it.kind === "seating_row") {
          var riser = tagMesh(new THREE.Mesh(
            new THREE.BoxGeometry(w, 0.24, d),
            new THREE.MeshStandardMaterial({
              color: it.selected ? 0x4b3b14 : 0x1a1e2a,
              emissive: accentHex,
              emissiveIntensity: it.selected ? 0.3 : 0.08
            })
          ));
          riser.position.y = 0.12;
          itemGrp.add(riser);
        } else if (it.kind === "wall") {
          var wMesh = tagMesh(new THREE.Mesh(
            new THREE.BoxGeometry(w, 2.2, Math.max(0.28, d)),
            new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 })
          ));
          wMesh.position.y = 1.1;
          itemGrp.add(wMesh);
        } else {
          // Standing zones, bars, kitchens, toilets, exits, booths, etc.
          var boxH = it.bookable ? 0.28 : (it.kind === "bar" || it.kind === "registration" ? 1.05 : 0.75);
          var boxColor = it.bookable
            ? (it.selected ? 0xf5b82e : 0x1a222d)
            : (it.kind === "emergency_exit" ? 0x7f1d1d : it.kind === "entrance" ? 0x14532d : 0x242636);
          var box = tagMesh(new THREE.Mesh(
            new THREE.BoxGeometry(w, boxH, d),
            new THREE.MeshStandardMaterial({
              color: boxColor,
              emissive: it.bookable ? accentHex : new THREE.Color(0x000000),
              emissiveIntensity: it.selected ? 0.32 : (it.bookable ? 0.14 : 0),
              roughness: 0.5
            })
          ));
          box.position.y = boxH / 2;
          itemGrp.add(box);
          if (items.length <= 36 || it.selected || !it.bookable) {
            var spG = makeLabelSprite(it.label, it.bookable ? it.statusColor : "#94A3B8");
            spG.position.set(0, boxH + 1.0, 0);
            itemGrp.add(spG);
          }
        }

        venueGroup.add(itemGrp);

        // Collect seat instances in world space
        if (it.seatNodes && it.seatNodes.length > 0) {
          var cos = Math.cos(rotY);
          var sin = Math.sin(rotY);
          for (var s = 0; s < it.seatNodes.length; s++) {
            var sn = it.seatNodes[s];
            var lx = (sn.ox / 100) * roomW;
            var lz = (sn.oy / 100) * roomH;
            var wx = pos.x + lx * cos + lz * sin;
            var wz = pos.z - lx * sin + lz * cos;
            chairTransforms.push({ x: wx, y: baseY + 0.34, z: wz });
            chairColors.push(new THREE.Color(sn.color || it.statusColor || "#22C55E"));
          }
        }
      }

      // Render all chairs with a single InstancedMesh for 60fps arena performance
      if (chairTransforms.length > 0) {
        var chairGeo = new THREE.CylinderGeometry(0.24, 0.26, 0.44, 10);
        var chairMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.2 });
        var inst = new THREE.InstancedMesh(chairGeo, chairMat, chairTransforms.length);
        var dummy = new THREE.Object3D();
        for (var c = 0; c < chairTransforms.length; c++) {
          var tr = chairTransforms[c];
          dummy.position.set(tr.x, tr.y, tr.z);
          dummy.updateMatrix();
          inst.setMatrixAt(c, dummy.matrix);
          inst.setColorAt(c, chairColors[c]);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        venueGroup.add(inst);
      }
    }

    function setCameraPreset(preset, targetItemId) {
      var roomW = Math.max(12, Math.min(72, currentSnapshot.widthMeters || 24));
      var roomH = Math.max(12, Math.min(72, currentSnapshot.heightMeters || 20));
      var span = Math.max(roomW, roomH);

      if (preset === "top") {
        camState.goalYaw = 0;
        camState.goalPitch = 1.48;
        camState.goalDist = span * 1.25;
        camState.goalTarget.set(0, 0, 0);
      } else if (preset === "stage") {
        camState.goalYaw = Math.PI;
        camState.goalPitch = 0.42;
        camState.goalDist = span * 0.9;
        camState.goalTarget.set(0, 1.0, 2);
      } else if (preset === "entrance") {
        camState.goalYaw = 0;
        camState.goalPitch = 0.32;
        camState.goalDist = span * 0.95;
        camState.goalTarget.set(0, 1.0, -roomH * 0.2);
      } else if (preset === "seat_sightline") {
        var items = currentSnapshot.items || [];
        var picked = items.find(function (x) { return x.id === targetItemId; }) ||
          items.find(function (x) { return x.selected; }) ||
          items.find(function (x) { return x.bookable; });
        var stage = items.find(function (x) { return x.kind === "stage" || x.kind === "dj_booth"; });
        if (picked) {
          var pW = toWorld(picked.x, picked.y, roomW, roomH);
          var sW = stage ? toWorld(stage.x, stage.y, roomW, roomH) : { x: 0, z: -roomH * 0.4 };
          var angle = Math.atan2(pW.x - sW.x, pW.z - sW.z);
          camState.goalYaw = angle;
          camState.goalPitch = 0.16;
          camState.goalDist = 3.2;
          camState.goalTarget.set(sW.x * 0.4 + pW.x * 0.6, 1.35, sW.z * 0.4 + pW.z * 0.6);
        }
      } else {
        camState.goalYaw = 0.48;
        camState.goalPitch = 0.72;
        camState.goalDist = span * 1.28;
        camState.goalTarget.set(0, 0.6, 0);
      }
    }

    // Pointer + Pinch Orbit & Raycast Picking
    var pointers = new Map();
    var dragStart = null;
    var lastPinchDist = null;
    var raycaster = new THREE.Raycaster();
    var ndc = new THREE.Vector2();

    canvas.addEventListener("pointerdown", function (e) {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        dragStart = { x: e.clientX, y: e.clientY, moved: false };
      } else {
        dragStart = null;
      }
    });

    canvas.addEventListener("pointermove", function (e) {
      if (!pointers.has(e.pointerId)) return;
      var prev = pointers.get(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 1 && dragStart) {
        var dx = e.clientX - prev.x;
        var dy = e.clientY - prev.y;
        if (Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) > 5) {
          dragStart.moved = true;
        }
        camState.goalYaw -= dx * 0.008;
        camState.goalPitch = Math.max(0.12, Math.min(1.5, camState.goalPitch + dy * 0.007));
      } else if (pointers.size === 2) {
        var pts = Array.from(pointers.values());
        var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (lastPinchDist !== null) {
          var scale = lastPinchDist / Math.max(dist, 10);
          camState.goalDist = Math.max(5, Math.min(95, camState.goalDist * scale));
        }
        lastPinchDist = dist;
      }
    });

    canvas.addEventListener("pointerup", function (e) {
      if (pointers.size === 1 && dragStart && !dragStart.moved) {
        var rect = canvas.getBoundingClientRect();
        ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(ndc, camera);
        var hits = raycaster.intersectObjects(pickables, false);
        if (hits.length > 0 && hits[0].object.userData && hits[0].object.userData.itemId) {
          emitToHost({ type: "ITEM_SELECTED", itemId: hits[0].object.userData.itemId });
        }
      }
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinchDist = null;
      if (pointers.size === 0) dragStart = null;
    });

    canvas.addEventListener("wheel", function (e) {
      e.preventDefault();
      camState.goalDist = Math.max(5, Math.min(95, camState.goalDist + e.deltaY * 0.025));
    }, { passive: false });

    function resize() {
      var w = window.innerWidth || 320;
      var h = window.innerHeight || 320;
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }
    window.addEventListener("resize", resize);
    resize();

    rebuildScene(currentSnapshot);
    setCameraPreset("isometric", null);

    function animate() {
      requestAnimationFrame(animate);
      camState.yaw += (camState.goalYaw - camState.yaw) * 0.14;
      camState.pitch += (camState.goalPitch - camState.pitch) * 0.14;
      camState.dist += (camState.goalDist - camState.dist) * 0.14;
      camState.target.lerp(camState.goalTarget, 0.14);

      camera.position.set(
        camState.target.x + Math.sin(camState.yaw) * Math.cos(camState.pitch) * camState.dist,
        camState.target.y + Math.sin(camState.pitch) * camState.dist,
        camState.target.z + Math.cos(camState.yaw) * Math.cos(camState.pitch) * camState.dist
      );
      camera.lookAt(camState.target);
      renderer.render(scene, camera);
    }
    animate();

    activeEngine = {
      syncLayout: rebuildScene,
      setCamera: setCameraPreset,
      setLighting: applyLightingMood
    };
    emitToHost({ type: "SCENE_READY", engine: "three" });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Engine B: Offline Zero-CDN True-3D Projected Canvas Fallback
  // ---------------------------------------------------------------------------
  function startOfflineCanvas3D() {
    var canvas = document.getElementById("sceneCanvas");
    var ctx = canvas.getContext("2d");
    var state = { yaw: 0.52, pitch: 0.68, zoom: 1.05, hitBoxes: [] };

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
        var bh = it.kind === "stage" || it.kind === "dj_booth" ? 6.5 : (it.bookable ? 4.0 : 3.0);
        var by = (it.elevation || 0) * 2.2;
        var topCol = it.selected ? "#F5B82E" : (it.kind === "stage" ? "#3b2c12" : "#1c1f2b");
        var sideCol = it.selected ? "#9a6c10" : "#101219";
        var bounds = drawBox(it.x - 50, by, it.y - 50, it.width, bh, it.height, topCol, sideCol, it.statusColor || "#64748B", w, h);
        state.hitBoxes.push({ itemId: it.id, bounds: bounds });

        ctx.fillStyle = it.selected ? "#141108" : "#FFFFFF";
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
      syncLayout: function () { render(); },
      setCamera: function (preset) {
        if (preset === "top") { state.yaw = 0; state.pitch = 1.45; state.zoom = 1.0; }
        else if (preset === "stage") { state.yaw = Math.PI; state.pitch = 0.45; state.zoom = 1.15; }
        else if (preset === "entrance") { state.yaw = 0; state.pitch = 0.35; state.zoom = 1.15; }
        else if (preset === "seat_sightline") { state.yaw = 0.12; state.pitch = 0.22; state.zoom = 1.55; }
        else { state.yaw = 0.52; state.pitch = 0.68; state.zoom = 1.05; }
        render();
      },
      setLighting: function () { render(); }
    };
    render();
    emitToHost({ type: "SCENE_READY", engine: "canvas3d" });
  }

  // Load Three.js from CDN with fast timeout fallback to offline 3D engine
  var started = false;
  var fallbackTimer = setTimeout(function () {
    if (!started) {
      started = true;
      startOfflineCanvas3D();
    }
  }, 1800);

  var script = document.createElement("script");
  script.src = "https://unpkg.com/three@0.160.0/build/three.min.js";
  script.async = true;
  script.onload = function () {
    if (started) return;
    clearTimeout(fallbackTimer);
    started = true;
    if (!startThreeEngine()) {
      startOfflineCanvas3D();
    }
  };
  script.onerror = function () {
    if (started) return;
    clearTimeout(fallbackTimer);
    started = true;
    startOfflineCanvas3D();
  };
  document.head.appendChild(script);
})();
</script>
</body>
</html>`;
}
