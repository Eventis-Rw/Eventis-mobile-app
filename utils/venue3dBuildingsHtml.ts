/**
 * Buildings and stages for the 3D venue scene, one architecture per venue category.
 * Browser JavaScript kept as a string; it builds on createScenery() in venue3dSceneryHtml.ts.
 */
export const VENUE_3D_BUILDINGS_JS: string = String.raw`
function createBuildings(THREE, S, lowPower, seeded) {
  // floor, wall, lower wall, top of the cut wall, ceiling, lowest ceiling height
  var ROOMS = {
    club: { floor: "floorDark", wall: "brick", low: null, cap: "paintDark", ceiling: "black", height: 4.6 },
    restaurant: { floor: "oak", wall: "plaster", low: "walnut", cap: "skirting", ceiling: "white", height: 3.8 },
    wedding: { floor: "marble", wall: "white", low: "skirting", cap: "skirting", ceiling: "white", height: 6 },
    hotel: { floor: "ballroomCarpet", wall: "damask", low: "walnut", cap: "skirting", ceiling: "white", height: 6 },
    conference: { floor: "officeCarpet", wall: "grey", low: null, cap: "skirting", ceiling: "ceilingTile", height: 5 },
    concert: { floor: "floorDark", wall: "concrete", low: null, cap: "paintDark", ceiling: "black", height: 8 },
    custom: { floor: "oak", wall: "white", low: "skirting", cap: "skirting", ceiling: "white", height: 4.2 }
  };

  function windowBay(p, x, w, h, sill, arched) {
    p.box("skirting", w + 0.24, h + 0.24, 0.1, x, sill + h / 2, 0.02);
    p.box("nightWindow", w, h, 0.03, x, sill + h / 2, 0.07);
    p.box("skirting", 0.05, h, 0.06, x, sill + h / 2, 0.09);
    p.box("skirting", w, 0.05, 0.06, x, sill + h * 0.62, 0.09);
    p.box("skirting", w + 0.4, 0.07, 0.26, x, sill - 0.12, 0.1);
    if (arched) {
      p.put(new THREE.CircleGeometry(w / 2, 20, 0, Math.PI), "nightWindow", x, sill + h, 0.075);
      p.put(new THREE.TorusGeometry(w / 2 + 0.05, 0.07, 6, 20, Math.PI), "skirting", x, sill + h, 0.07);
      p.box("skirting", 0.05, w / 2, 0.05, x, sill + h + w / 4, 0.09);
    }
  }
  function sconce(p, x, y) {
    p.box("brass", 0.1, 0.3, 0.06, x, y, 0.05);
    p.cyl("warmLight", 0.09, 0.06, 0.2, x, y + 0.13, 0.16, 12);
  }
  function drapePair(p, x, w, h) {
    [-1, 1].forEach(function (s) { p.box("ivoryDrape", 0.62, h, 0.14, x + s * (w / 2 + 0.28), h / 2, 0.14); });
    p.bar("brass", [x - w / 2 - 0.75, h, 0.16], [x + w / 2 + 0.75, h, 0.16], 0.03);
  }
  function picture(p, x, y, w, h, mat) {
    p.box("walnut", w + 0.12, h + 0.12, 0.05, x, y, 0.03);
    p.box(mat, w, h, 0.02, x, y, 0.06);
  }

  function dressWall(p, style, len, wh, free) {
    var n = Math.max(2, Math.round(len / (style === "wedding" || style === "hotel" ? 4.6 : 3.7)));
    for (var i = 0; i < n; i++) {
      var x = ((i + 0.5) / n - 0.5) * len;
      var edge = (i / n - 0.5) * len;
      if (style === "wedding" || style === "hotel") {
        p.box("skirting", 0.42, wh, 0.14, edge, wh / 2, 0.06);
        p.box("skirting", 0.6, 0.24, 0.24, edge, wh - 0.5, 0.1);
        p.box("skirting", 0.56, 0.3, 0.2, edge, 0.15, 0.08);
      }
      if (style === "concert") {
        p.box("concrete", 0.5, wh, 0.3, edge, wh / 2, 0.1);
        p.box("metal", len / n - 0.6, 0.09, 0.09, x, wh - 0.7, 0.4);
      }
      if (!free(x)) continue;
      if (style === "restaurant") {
        if (i % 2) { picture(p, x - 0.45, 2.15, 0.62, 0.8, "teal"); picture(p, x + 0.45, 2.15, 0.62, 0.8, "wineDrape"); sconce(p, x, 2.1); }
        else windowBay(p, x, 2, 1.75, 1.05);
      } else if (style === "wedding") {
        windowBay(p, x, 1.7, wh * 0.5, 0.7, true);
        drapePair(p, x, 1.9, wh * 0.86);
      } else if (style === "hotel") {
        p.box("skirting", 2.7, wh * 0.56, 0.05, x, wh * 0.52, 0.03);
        p.box("damask", 2.5, wh * 0.56 - 0.2, 0.06, x, wh * 0.52, 0.035);
        sconce(p, x, wh * 0.44);
      } else if (style === "conference") {
        if (i % 2) p.box("slats", len / n - 0.5, wh - 0.5, 0.1, x, wh / 2, 0.05);
        else windowBay(p, x, 2.5, 2.3, 0.9);
      } else if (style === "club") {
        p.box(i % 2 ? "pinkLight" : "blueLight", 0.05, wh * 0.72, 0.05, x - 0.95, wh * 0.46, 0.06);
        p.box("black", 1.25, 1.25, 0.09, x + 0.2, wh * 0.55, 0.05);
        for (var f = 0; f < 4; f++) p.box("paintDark", 0.1, 1.2, 0.08, x - 0.22 + f * 0.28, wh * 0.55, 0.12);
        p.cyl("darkMetal", 0.02, 0.02, 0.5, x + 0.2, wh * 0.86, 0.3, 6);
      } else if (style === "concert") {
        p.box("slats", len / n - 1, wh * 0.44, 0.16, x, wh * 0.62, 0.12, 0, 0.05);
        p.box("blackDrape", len / n - 0.7, wh * 0.36, 0.08, x, wh * 0.18, 0.1);
        p.box("warmLight", 0.7, 0.07, 0.07, x, wh * 0.4, 0.22);
      } else {
        if (i % 2) picture(p, x, 1.9, 1.3, 0.9, "teal"); else windowBay(p, x, 1.9, 1.7, 1);
      }
    }
  }

  function chandelier(p, x, top, z, r) {
    var y = top - r * 1.9;
    p.cyl("brass", 0.015, 0.015, r * 1.2, x, top - r * 0.6, z, 6);
    [[r, 0], [r * 0.62, r * 0.42]].forEach(function (ring, k) {
      p.put(new THREE.TorusGeometry(ring[0], 0.024, 6, 28), "brass", x, y + ring[1], z, 0, Math.PI / 2);
      var n = k ? 7 : 12;
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2;
        var cx = x + Math.cos(a) * ring[0];
        var cz = z + Math.sin(a) * ring[0];
        p.ball("warmLight", 0.055, cx, y + ring[1] + 0.13, cz, 1.6);
        p.cyl("glass", 0.018, 0.004, 0.22, cx, y + ring[1] - 0.13, cz, 5);
        if (i % 3 === 0) p.bar("brass", [cx, y + ring[1], cz], [x, y + r * 0.95, z], 0.01);
      }
    });
  }

  function ceilingFor(p, style, room, wh, tables) {
    var W = room.w;
    var D = room.h;
    p.box(ROOMS[style].ceiling, W + 1, 0.12, D + 1, 0, wh + 0.06, 0);
    var nx = Math.max(2, Math.round(W / 6));
    var nz = Math.max(2, Math.round(D / 6));
    var i;
    var j;
    if (style === "wedding" || style === "hotel") {
      for (i = 0; i <= nx; i++) p.box("skirting", 0.34, 0.3, D, (i / nx - 0.5) * W, wh - 0.12, 0);
      for (j = 0; j <= nz; j++) p.box("skirting", W, 0.3, 0.34, 0, wh - 0.12, (j / nz - 0.5) * D);
      for (i = 0; i < nx; i += 2) for (j = 1; j < nz; j += 2) chandelier(p, ((i + 0.5) / nx - 0.5) * W, wh, ((j + 0.5) / nz - 0.5) * D, 0.85);
    } else if (style === "restaurant" || style === "custom") {
      for (j = 0; j <= nz * 2; j++) p.box("walnut", W, 0.24, 0.18, 0, wh - 0.1, (j / (nz * 2) - 0.5) * D);
      tables.forEach(function (t) {
        // High enough to stay out of the view from a seat
        p.cyl("black", 0.008, 0.008, wh - 2.95, t[0], wh - (wh - 2.95) / 2, t[1], 5);
        p.cyl("brass", 0.05, 0.24, 0.2, t[0], 2.9, t[1], 18);
        p.ball("warmLight", 0.075, t[0], 2.81, t[1]);
      });
    } else if (style === "conference") {
      for (i = 0; i < nx; i++) for (j = 0; j < nz; j++) p.box("whiteLight", 1.2, 0.03, 0.6, ((i + 0.5) / nx - 0.5) * W, wh - 0.02, ((j + 0.5) / nz - 0.5) * D);
      p.box("black", 0.45, 0.2, 0.5, 0, wh - 0.6, -D * 0.05);
    } else {
      for (i = 0; i <= 2; i++) p.truss([(i / 2 - 0.5) * W * 0.8, wh - 0.5, -D / 2], [(i / 2 - 0.5) * W * 0.8, wh - 0.5, D / 2], 0.34);
      for (j = 0; j < 4; j++) {
        var z = ((j + 0.5) / 4 - 0.5) * D;
        p.truss([-W / 2, wh - 0.5, z], [W / 2, wh - 0.5, z], 0.34);
        for (i = 0; i < 6; i++) {
          p.cyl("black", 0.13, 0.17, 0.34, ((i + 0.5) / 6 - 0.5) * W * 0.9, wh - 0.95, z, 10, 0.3);
          p.cyl(["pinkLight", "blueLight", "warmLight"][(i + j) % 3], 0.12, 0.12, 0.02, ((i + 0.5) / 6 - 0.5) * W * 0.9, wh - 1.12, z - 0.05, 10, 0.3);
        }
      }
      if (style === "club") {
        p.ball("chrome", 0.45, 0, wh - 1.35, -D * 0.14);
        p.cyl("metal", 0.012, 0.012, 0.9, 0, wh - 0.45, -D * 0.14, 5);
      }
    }
  }

  // Four walls you can look over from outside, plus a ceiling only shown from inside
  function room(style, size, stageTop, doors, tables) {
    var def = ROOMS[style];
    var wh = Math.max(def.height, size.span * 0.14, stageTop + (stageTop > 3 ? 0.9 : 0));
    var walls = [];
    [[0, -1, 0], [-1, 0, Math.PI / 2], [1, 0, -Math.PI / 2], [0, 1, Math.PI]].forEach(function (dir, index) {
      var len = (dir[0] === 0 ? size.w : size.h) + 1;
      var group = new THREE.Group();
      group.position.set(dir[0] * (size.w / 2 + 0.5), 0, dir[1] * (size.h / 2 + 0.5));
      group.rotation.y = dir[2];
      var batch = new S.Batch();
      var p = S.pen(batch);
      var own = doors.filter(function (d) { return d.wall === index; });
      p.box(def.wall, len, wh, 0.3, 0, wh / 2, -0.15);
      p.box(def.cap, len + 0.6, 0.14, 0.5, 0, wh + 0.07, -0.17);
      if (def.low) {
        p.box(def.low, len, 0.95, 0.06, 0, 0.475, 0.03);
        p.box("skirting", len, 0.06, 0.1, 0, 0.97, 0.05);
      }
      p.box(def.low ? "skirting" : "paintDark", len, 0.16, 0.09, 0, 0.08, 0.05);
      if (style === "wedding" || style === "hotel") p.box("skirting", len, 0.26, 0.26, 0, wh - 0.13, 0.12);
      dressWall(p, style, len, wh, function (x) {
        return own.every(function (d) { return Math.abs(d.at - x) > d.w / 2 + 1.5; });
      });
      own.forEach(function (d) {
        var m = new THREE.Matrix4().makeTranslation(d.at, 0, 0);
        S.doorway(S.pen(batch, m), d.w, 2.25, d.exit);
      });
      batch.flush(group);
      group.userData.dir = dir;
      walls.push(group);
    });
    var ceiling = new THREE.Group();
    var cb = new S.Batch();
    ceilingFor(S.pen(cb), style, size, wh, tables);
    cb.flush(ceiling);
    return { walls: walls, ceiling: ceiling, height: wh, floor: def.floor };
  }

  // Street side of the building, so it stands somewhere real
  function grounds(p, size, festival) {
    var rand = seeded(88);
    if (!festival) {
      p.box("paving", size.w + 13, 0.06, size.h + 13, 0, -0.13, 0);
      // The street and the neighbours across it
      var far = -size.h / 2 - 14;
      p.box("floorDark", size.w * 5, 0.05, 8, 0, -0.14, far);
      p.box("floorDark", 8, 0.05, size.h * 5, -size.w / 2 - 14, -0.15, 0);
      for (var s = -9; s <= 9; s++) {
        p.box("white", 2, 0.02, 0.16, s * size.w * 0.22, -0.1, far);
        p.box("white", 0.16, 0.02, 2, -size.w / 2 - 14, -0.11, s * size.h * 0.22);
      }
      for (var b = 0; b < 11; b++) {
        var bw = 9 + rand() * 7;
        var bh = 5 + rand() * 9;
        var bx = (b - 5) * 17;
        house(p, bx, far - 11 - bw / 2, bw, bh, bw, b);
        if (b < 8) house(p, -size.w / 2 - 25 - bw / 2, (b - 2.5) * 17, bw, bh * 0.8, bw, b + 3);
      }
      for (var v = 0; v < 6; v++) car(p, (v - 2.6) * size.w * 0.42, far + (v % 2 ? 1.9 : -1.9), ["white", "red", "grey", "paintDark", "teal"][v % 5]);
    }
    var n = lowPower ? 8 : 18;
    for (var i = 0; i < n; i++) {
      var a = Math.PI * (0.86 + (i / (n - 1)) * 1.28);
      var r = festival ? 1.02 : 0.98;
      var x = Math.cos(a) * (size.w * r + 5);
      var z = Math.sin(a) * (size.h * r + 5) + (festival ? size.h * 0.05 : 0);
      if (festival && Math.abs(x) < size.w * 0.42) continue;
      S.tree(p, x + rand() * 3, z + rand() * 3, (festival ? 9 : 5) + rand() * 3.5, rand);
    }
    if (festival) return;
    for (var c = 0; c < 7; c++) {
      var cx = -size.w / 2 - 4.6;
      var cz = (c / 6 - 0.5) * size.h * 0.95;
      car(p, cx, cz, ["white", "paintDark", "red", "grey", "teal"][c % 5]);
    }
    [-1, 1].forEach(function (s) {
      p.cyl("darkMetal", 0.05, 0.08, 4.4, s * (size.w / 2 + 5), 2.2, -size.h * 0.36, 8);
      p.ball("warmLight", 0.2, s * (size.w / 2 + 5), 4.5, -size.h * 0.36);
    });
  }
  // Plastered block with rows of windows, a parapet and a water tank
  function house(p, x, z, w, h, d, i) {
    p.box(["plaster", "brick", "white", "concrete"][i % 4], w, h, d, x, h / 2, z);
    p.box("skirting", w + 0.3, 0.3, d + 0.3, x, h, z);
    p.box("paintDark", w - 0.4, 0.34, d - 0.4, x, h + 0.01, z);
    p.cyl("black", 0.7, 0.7, 1.3, x + w * 0.25, h + 0.9, z - d * 0.2, 12);
    var floors = Math.max(1, Math.floor(h / 2.9));
    var n = Math.floor(w / 2.3);
    for (var f = 0; f < floors; f++) {
      for (var k = 0; k < n; k++) {
        var lit = (k * 7 + f * 5 + i * 3) % 5 < 2;
        var off = ((k + 0.5) / n - 0.5) * w;
        p.box(lit ? "homeLight" : "blackGloss", 1.1, 1.3, 0.06, x + off, 1.6 + f * 2.9, z + d / 2 + 0.02);
        p.box(lit ? "blackGloss" : "homeLight", 0.06, 1.3, 1.1, x + w / 2 + 0.02, 1.6 + f * 2.9, z + off * (d / w));
      }
    }
  }
  function car(p, x, z, paint) {
    p.box(paint, 4.1, 0.62, 1.75, x, 0.62, z);
    p.put(taper(2.3, 0.56, 1.6, 0.72), "blackGloss", x - 0.15, 1.2, z);
    p.box(paint, 1.5, 0.04, 1.25, x - 0.15, 1.49, z);
    [-1, 1].forEach(function (sx) {
      [-1, 1].forEach(function (sz) { p.cyl("black", 0.33, 0.33, 0.2, x + sx * 1.28, 0.33, z + sz * 0.8, 14, Math.PI / 2); });
    });
    [-1, 1].forEach(function (sz) { p.box("whiteLight", 0.03, 0.13, 0.32, x + 2.06, 0.7, z + sz * 0.6); p.box("red", 0.03, 0.12, 0.3, x - 2.06, 0.74, z + sz * 0.6); });
  }
  function taper(w, h, d, k) {
    var g = new THREE.BoxGeometry(w, h, d);
    var a = g.attributes.position;
    for (var i = 0; i < a.count; i++) if (a.getY(i) > 0) { a.setX(i, a.getX(i) * k); a.setZ(i, a.getZ(i) * 0.86); }
    g.computeVertexNormals();
    return g;
  }

  // --- Stages. Each returns the deck height, its top, people on it and an optional screen ---
  function steps(p, w, deck, z) {
    var n = Math.max(1, Math.round(deck / 0.2));
    for (var i = 0; i < n; i++) p.box("walnut", w, (deck * (n - i)) / (n + 1), 0.3, 0, (deck * (n - i)) / (n + 1) / 2, z + 0.15 + i * 0.3);
  }
  function lectern(p, x, y, z) {
    p.put(taper(0.62, 1.05, 0.42, 1.12), "walnut", x, y + 0.52, z);
    p.box("oak", 0.72, 0.04, 0.5, x, y + 1.09, z, 0, 0.2);
    p.bar("black", [x + 0.12, y + 1.1, z], [x + 0.05, y + 1.38, z - 0.12], 0.012);
    p.ball("black", 0.03, x + 0.05, y + 1.4, z - 0.13);
  }
  function flowerStand(p, x, y, z) {
    p.cyl("brass", 0.05, 0.13, 1, x, y + 0.5, z, 10);
    p.ball("flowers", 0.34, x, y + 1.2, z, 0.85);
    for (var i = 0; i < 5; i++) p.ball("flowers", 0.17, x + Math.cos(i * 1.257) * 0.28, y + 1.05, z + Math.sin(i * 1.257) * 0.28);
  }

  function weddingStage(p, w, d) {
    var deck = 0.42;
    var h = 3.9;
    var i;
    p.box("white", w, deck, d, 0, deck / 2, 0);
    p.box("rug", w * 0.6, 0.02, d * 0.92, 0, deck + 0.01, 0);
    steps(p, 2.6, deck, d / 2);
    p.box("ivoryDrape", w * 0.96, h, 0.16, 0, deck + h / 2, -d / 2 + 0.2);
    for (i = 0; i < 7; i++) {
      var sx = ((i + 0.5) / 7 - 0.5) * w * 0.96;
      p.put(new THREE.TorusGeometry(w * 0.068, 0.14, 6, 14, Math.PI), "ivoryDrape", sx, deck + h, -d / 2 + 0.32, 0, 0, Math.PI);
    }
    // Curtain of fairy lights
    var rand = seeded(12);
    for (i = 0; i < (lowPower ? 60 : 190); i++) p.box("warmLight", 0.03, 0.03, 0.02, (rand() - 0.5) * w * 0.9, deck + 0.4 + rand() * (h - 0.5), -d / 2 + 0.3);
    // Flower arch behind the couple
    var r = 1.75;
    for (i = 0; i <= 22; i++) {
      var a = (i / 22) * Math.PI;
      p.ball("flowers", 0.2 + (i % 3) * 0.045, Math.cos(a) * r, deck + 1.1 + Math.sin(a) * r, -d / 2 + 0.62);
    }
    [-1, 1].forEach(function (s) {
      for (i = 0; i < 5; i++) p.ball("flowers", 0.24, s * r, deck + 0.12 + i * 0.24, -d / 2 + 0.62);
      flowerStand(p, s * w * 0.42, deck, d * 0.28);
    });
    var tw = Math.min(5.4, w * 0.44);
    p.box("linen", tw, 0.76, 0.8, 0, deck + 0.38, d * 0.12);
    p.box("linenTop", tw + 0.04, 0.03, 0.84, 0, deck + 0.775, d * 0.12);
    for (i = 0; i < 9; i++) p.ball("flowers", 0.13, (i / 8 - 0.5) * tw * 0.92, deck + 0.78, d * 0.12 + 0.34);
    var people = [];
    for (i = 0; i < 6; i++) {
      people.push({ x: ((i + 0.5) / 6 - 0.5) * tw * 0.9, y: deck, z: d * 0.12 - 0.72, yaw: Math.PI, pose: i % 2 ? "sit" : "sitHer", cloth: i === 2 ? 0xf6f2ea : i === 3 ? 0x17181d : i % 2 ? 0x26324a : 0xc98d98, seat: true });
    }
    return { deck: deck, top: deck + h, people: people };
  }

  function galaStage(p, w, d) {
    var deck = 0.62;
    var h = 4.2;
    p.box("walnut", w, deck, d, 0, deck / 2, 0);
    p.box("brass", w, 0.05, 0.03, 0, deck - 0.04, d / 2 + 0.015);
    [-1, 1].forEach(function (s) {
      p.box("wineDrape", w * 0.27, h, 0.2, s * w * 0.355, deck + h / 2, -d / 2 + 0.22);
      flowerStand(p, s * w * 0.4, deck, d * 0.22);
      p.cyl("warmLight", 0.09, 0.09, 0.05, s * w * 0.25, deck + 0.05, -d / 2 + 0.7, 12);
    });
    p.box("wineDrape", w, 0.62, 0.3, 0, deck + h - 0.2, -d / 2 + 0.3);
    p.box("brass", w, 0.07, 0.34, 0, deck + h - 0.53, -d / 2 + 0.3);
    p.box("black", w * 0.46, h * 0.74, 0.1, 0, deck + h * 0.47, -d / 2 + 0.2);
    steps(p, 1.8, deck, d / 2);
    lectern(p, -w * 0.2, deck, d * 0.2);
    return {
      deck: deck, top: deck + h,
      screen: { w: w * 0.44, h: h * 0.7, x: 0, y: deck + h * 0.47, z: -d / 2 + 0.27, kind: "led" },
      people: [
        { x: -w * 0.2, y: deck, z: d * 0.2 - 0.42, yaw: Math.PI, pose: "stand", cloth: 0x17181d },
        { x: w * 0.12, y: deck, z: d * 0.05, yaw: Math.PI, pose: "standHer", cloth: 0x8f1f38 }
      ]
    };
  }

  function speakerStage(p, w, d) {
    var deck = 0.5;
    var h = 4;
    p.box("paintDark", w, deck, d, 0, deck / 2, 0);
    p.box("whiteLight", w, 0.03, 0.02, 0, deck - 0.05, d / 2 + 0.012);
    p.box("slats", w, h, 0.18, 0, deck + h / 2, -d / 2 + 0.16);
    p.box("black", w * 0.56 + 0.16, w * 0.215 + 0.16, 0.08, 0, deck + h * 0.55, -d / 2 + 0.3);
    steps(p, 1.8, deck, d / 2);
    lectern(p, -w * 0.33, deck, d * 0.14);
    plantBox(p, w * 0.45, deck, -d * 0.12);
    plantBox(p, -w * 0.45, deck, -d * 0.12);
    p.cyl("oak", 0.36, 0.36, 0.04, w * 0.25, deck + 0.45, d * 0.12, 20);
    p.cyl("darkMetal", 0.03, 0.03, 0.44, w * 0.25, deck + 0.22, d * 0.12, 8);
    var people = [{ x: -w * 0.33, y: deck, z: d * 0.14 - 0.42, yaw: Math.PI, pose: "standHer", cloth: 0x1f5c66 }];
    [0.17, 0.33].forEach(function (k, i) {
      people.push({ x: w * k, y: deck, z: d * 0.05, yaw: Math.PI + (i ? 0.4 : -0.4), pose: i ? "sitHer" : "sit", cloth: i ? 0xb5556a : 0x26324a, seat: true });
    });
    return {
      deck: deck, top: deck + h, people: people,
      screen: { w: w * 0.56, h: w * 0.215, x: 0, y: deck + h * 0.55, z: -d / 2 + 0.36, kind: "slide" }
    };
  }
  function plantBox(p, x, y, z) {
    p.box("white", 0.42, 0.5, 0.42, x, y + 0.25, z);
    for (var i = 0; i < 6; i++) p.ball("foliage", 0.24, x + Math.cos(i * 1.9) * 0.14, y + 0.72 + i * 0.13, z + Math.sin(i * 1.9) * 0.14, 1.2);
  }

  // Instruments and rigging for live music
  function bandGear(p, w, d, deck, k) {
    var x = w * 0.02;
    var z = -d * 0.16;
    p.box("black", 2.6 * k, 0.32 * k, 2.2 * k, x, deck + 0.16 * k, z);
    var y = deck + 0.32 * k;
    p.cyl("red", 0.3 * k, 0.3 * k, 0.42 * k, x, y + 0.31 * k, z + 0.5 * k, 20, Math.PI / 2);
    p.cyl("china", 0.27 * k, 0.27 * k, 0.02, x, y + 0.31 * k, z + 0.72 * k, 20, Math.PI / 2);
    [[-0.3, 0.72, 0.42, 0.16], [0.26, 0.72, 0.42, 0.17], [0.62, 0.48, 0.1, 0.21], [-0.55, 0.6, 0.05, 0.17]].forEach(function (t) {
      p.cyl("red", t[3] * k, t[3] * k, 0.22 * k, x + t[0] * k, y + t[1] * k, z + t[2] * k, 16, 0.18);
      p.cyl("china", t[3] * k, t[3] * k, 0.012, x + t[0] * k, y + (t[1] + 0.115) * k, z + (t[2] + 0.02) * k, 16, 0.18);
    });
    [[-0.85, 1.12, 0.35], [0.82, 1.2, 0.35], [-0.78, 0.86, -0.05]].forEach(function (c) {
      p.cyl("brass", 0.235 * k, 0.235 * k, 0.012, x + c[0] * k, y + c[1] * k, z + c[2] * k, 20, 0.22);
      p.cyl("chrome", 0.012, 0.012, c[1] * k, x + c[0] * k, y + (c[1] * k) / 2, z + c[2] * k, 5);
    });
    [-0.34, -0.25, 0.27, 0.36].forEach(function (q, i) {
      p.box("black", 0.78 * k, 1.05 * k, 0.42 * k, w * q, deck + 0.53 * k, -d * 0.27);
      p.box("paintDark", 0.7 * k, 0.72 * k, 0.02, w * q, deck + 0.42 * k, -d * 0.27 + 0.22 * k);
      if (i === 1 || i === 2) p.box("black", 0.72 * k, 0.32 * k, 0.4 * k, w * q, deck + 1.22 * k, -d * 0.27);
    });
    [-0.24, 0, 0.24].forEach(function (q) {
      p.cyl("chrome", 0.012, 0.012, 1.5 * k, w * q, deck + 0.75 * k, d * 0.34, 5);
      p.cyl("black", 0.13 * k, 0.15 * k, 0.02, w * q, deck + 0.01, d * 0.34, 14);
      p.bar("black", [w * q, deck + 1.5 * k, d * 0.34], [w * q, deck + 1.54 * k, d * 0.34 - 0.16 * k], 0.024 * k);
    });
    for (var m = 0; m < 5; m++) p.put(taper(0.72 * k, 0.36 * k, 0.5 * k, 0.94), "black", (m / 4 - 0.5) * w * 0.7, deck + 0.18 * k, d * 0.45, 0, 0.2);
    return [
      { x: 0, y: deck, z: d * 0.24, yaw: Math.PI, pose: "cheer", cloth: 0xd9c04a, scale: k },
      { x: -w * 0.25, y: deck, z: d * 0.12, yaw: Math.PI - 0.2, pose: "stand", cloth: 0x8c2f2b, scale: k },
      { x: w * 0.25, y: deck, z: d * 0.12, yaw: Math.PI + 0.2, pose: "standHer", cloth: 0xe8e4dc, scale: k },
      { x: x, y: y, z: z - 0.42 * k, yaw: Math.PI, pose: "sit", cloth: 0x1c1d22, scale: k }
    ];
  }

  function slideTexture() {
    var c = document.createElement("canvas");
    c.width = 768;
    c.height = 296;
    var x = c.getContext("2d");
    var g = x.createLinearGradient(0, 0, 768, 296);
    g.addColorStop(0, "#0c2c46");
    g.addColorStop(1, "#14606b");
    x.fillStyle = g;
    x.fillRect(0, 0, 768, 296);
    x.fillStyle = "#ffffff";
    x.font = "700 58px Georgia, serif";
    x.fillText("Welcome", 48, 104);
    x.font = "400 25px sans-serif";
    x.fillStyle = "#bfe3e2";
    x.fillText("Opening session", 50, 146);
    x.fillStyle = "#f5b82e";
    x.fillRect(50, 168, 92, 5);
    [70, 112, 92, 150, 186, 168].forEach(function (h, i) {
      x.fillStyle = i === 4 ? "#f5b82e" : "#5fb0b5";
      x.fillRect(452 + i * 45, 250 - h, 30, h);
    });
    x.fillStyle = "rgba(255,255,255,0.4)";
    x.fillRect(440, 250, 285, 2);
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // Gate at the edge of open-air and arena venues
  function gate(p, w, label) {
    var h = 4.6;
    [-1, 1].forEach(function (s) { p.truss([s * w / 2, 0, 0], [s * w / 2, h, 0], 0.5); });
    p.truss([-w / 2, h, 0], [w / 2, h, 0], 0.5);
    p.box("teal", w * 0.72, 1, 0.08, 0, h - 0.1, 0.32);
    p.box("warmLight", w * 0.7, 0.06, 0.1, 0, h - 0.66, 0.34);
    for (var i = 0; i < 4; i++) p.box("metal", 0.12, 1.1, 1.3, ((i + 0.5) / 4 - 0.5) * w * 0.9, 0.55, 0);
    return h + 0.6;
  }
  function foodStalls(p, w, d) {
    var n = Math.max(2, Math.floor(w / 4.6));
    for (var i = 0; i < n; i++) {
      var x = ((i + 0.5) / n - 0.5) * w;
      var c = ["red", "teal", "white"][i % 3];
      p.box(c, 3.7, 2.1, 2, x, 1.45, -d * 0.1);
      p.box("bottles", 2.5, 0.85, 0.05, x, 1.75, -d * 0.1 + 1.01);
      p.box("steel", 2.7, 0.07, 0.5, x, 1.28, -d * 0.1 + 1.24);
      p.box("tent", 3, 0.06, 1.15, x, 2.45, -d * 0.1 + 1.5, 0, 0.3);
      [-1, 1].forEach(function (s) { p.cyl("black", 0.36, 0.36, 0.25, x + s * 1.2, 0.36, -d * 0.1 + 0.95, 14, Math.PI / 2); });
      p.box("warmLight", 2.4, 0.05, 0.05, x, 2.2, -d * 0.1 + 1.06);
      p.cyl("walnut", 0.4, 0.4, 0.05, x, 1.02, d * 0.36, 16);
      p.cyl("darkMetal", 0.035, 0.035, 1, x, 0.5, d * 0.36, 8);
    }
    return 3;
  }

  return {
    room: room, grounds: grounds, weddingStage: weddingStage, galaStage: galaStage, speakerStage: speakerStage, bandGear: bandGear,
    slideTexture: slideTexture, gate: gate, foodStalls: foodStalls, taper: taper
  };
}
`;
