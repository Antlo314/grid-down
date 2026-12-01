// The City Generator for Night Shift's 3D board: built in code (no model file), so it
// loads with the board. A yellow industrial generator on a concrete pad, with a glass
// power core whose glowing column rises as the crews feed it, cooling fins, exhaust
// stacks, cables running off the pad and a beacon on top. At night it's the only light
// in the city: a warm light and a pool of light on the zones around it.
// board3d.js places it on the middle zone and calls setFill / setNight / spark.

import * as THREE from 'three';

const YELLOW = 0xd9a91a;
const CORE = 0xffd60a;

function stripeTex() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 16;
  const g = c.getContext('2d');
  g.fillStyle = '#1a1a1a';
  g.fillRect(0, 0, 128, 16);
  g.fillStyle = '#f2c018';
  for (let x = -16; x < 144; x += 16) {
    g.beginPath();
    g.moveTo(x, 16);
    g.lineTo(x + 8, 0);
    g.lineTo(x + 16, 0);
    g.lineTo(x + 8, 16);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function poolTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(255,214,120,1)');
  grd.addColorStop(0.35, 'rgba(255,190,90,.55)');
  grd.addColorStop(0.7, 'rgba(255,170,60,.18)');
  grd.addColorStop(1, 'rgba(255,160,50,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function sparkTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,230,1)');
  grd.addColorStop(0.3, 'rgba(255,200,80,.9)');
  grd.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

// Worn paint: speckle, a few rust streaks running down, darker toward the bottom.
let grime = null;
function grimeTex() {
  if (grime) return grime;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 256, 256);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let k = 0; k < 2600; k++) {
    const v = 150 + rnd() * 105;
    g.fillStyle = `rgba(${v},${v * 0.92},${v * 0.8},${0.15 + rnd() * 0.25})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  for (let k = 0; k < 22; k++) {
    const x = rnd() * 256;
    const y = rnd() * 120;
    const grd = g.createLinearGradient(x, y, x, y + 60 + rnd() * 120);
    grd.addColorStop(0, 'rgba(120,60,20,.55)');
    grd.addColorStop(1, 'rgba(120,60,20,0)');
    g.fillStyle = grd;
    g.fillRect(x, y, 2 + rnd() * 4, 180);
  }
  const fade = g.createLinearGradient(0, 160, 0, 256);
  fade.addColorStop(0, 'rgba(40,30,20,0)');
  fade.addColorStop(1, 'rgba(40,30,20,.45)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 256, 256);
  grime = new THREE.CanvasTexture(c);
  grime.colorSpace = THREE.SRGBColorSpace;
  return grime;
}

// The sign on its side: CITY POWER with a bolt.
function signTex() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#111316';
  g.fillRect(0, 0, 256, 96);
  g.strokeStyle = '#f2c018';
  g.lineWidth = 6;
  g.strokeRect(5, 5, 246, 86);
  g.fillStyle = '#f2c018';
  g.beginPath();
  g.moveTo(44, 14); g.lineTo(22, 52); g.lineTo(38, 52); g.lineTo(30, 84); g.lineTo(58, 40); g.lineTo(42, 40); g.lineTo(52, 14);
  g.closePath();
  g.fill();
  g.font = '900 34px system-ui, Arial, sans-serif';
  g.textBaseline = 'middle';
  g.fillText('CITY', 72, 32);
  g.fillText('POWER', 72, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The generator, standing on y = 0, about `size` across. poolR: how far its light reaches.
export function buildGenerator({ size = 0.8, poolR = 2.9 } = {}) {
  const root = new THREE.Group();
  const s = size / 0.8; // the parts below are laid out for an 0.8-wide footprint
  const body = new THREE.Group();
  body.scale.set(s, s * 1.25, s);
  root.add(body);

  const concrete = new THREE.MeshStandardMaterial({ color: 0x5a5d63, roughness: 0.95 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.55, metalness: 0.6 });
  const paint = new THREE.MeshStandardMaterial({ color: YELLOW, map: grimeTex(), roughness: 0.55, metalness: 0.25, emissive: 0x3a2a00, emissiveIntensity: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.7, metalness: 0.3 });
  const stripes = new THREE.MeshStandardMaterial({ map: stripeTex(), roughness: 0.8 });
  stripes.map.repeat.set(4, 1);

  // the pad, with hazard stripes round its edge
  const pad = shade(new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.05, 0.6), concrete));
  pad.position.y = 0.025;
  body.add(pad);
  for (const [w, d, x, z, ry] of [[0.78, 0.02, 0, 0.3, 0], [0.78, 0.02, 0, -0.3, 0], [0.6, 0.02, 0.39, 0, Math.PI / 2], [0.6, 0.02, -0.39, 0, Math.PI / 2]]) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, d), stripes);
    st.position.set(x, 0.04, z);
    st.rotation.y = ry;
    body.add(st);
  }

  // the main housing, on skids
  for (const z of [-0.12, 0.12]) {
    const skid = shade(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.05), steel));
    skid.position.set(-0.06, 0.068, z);
    body.add(skid);
  }
  const house = shade(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 0.34), paint));
  house.position.set(-0.06, 0.215, 0);
  body.add(house);
  const roof = shade(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.025, 0.36), steel));
  roof.position.set(-0.06, 0.357, 0);
  body.add(roof);
  // louvres down each side
  for (const z of [-0.172, 0.172]) {
    for (let k = 0; k < 6; k++) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.01), dark);
      l.position.set(-0.2 + k * 0.055, 0.2 + (k % 2) * 0.0, z);
      body.add(l);
      const l2 = l.clone();
      l2.position.y = 0.25;
      body.add(l2);
    }
  }
  // a control panel on the front, with a few lit buttons
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.12, 0.16), dark);
  panel.position.set(-0.316, 0.22, -0.05);
  body.add(panel);
  const leds = [];
  for (let k = 0; k < 3; k++) {
    const m = new THREE.MeshBasicMaterial({ color: [0x39ff88, 0xffd60a, 0xff3b3b][k], toneMapped: false });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), m);
    led.position.set(-0.323, 0.25 - k * 0.03, -0.09);
    body.add(led);
    leds.push(led);
  }

  // cooling fins on the roof
  for (let k = 0; k < 7; k++) {
    const fin = shade(new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.26), steel));
    fin.position.set(-0.24 + k * 0.05, 0.395, 0);
    body.add(fin);
  }

  // two exhaust stacks at the back
  for (const z of [-0.1, 0.1]) {
    const stack = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.3, 14), steel));
    stack.position.set(-0.26, 0.46, z);
    body.add(stack);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 14), dark);
    cap.position.set(-0.26, 0.615, z);
    body.add(cap);
  }

  // the power core: a glass column on the front of the pad; the glow rises as it fills
  const coreX = 0.24;
  const ringBase = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.05, 20), steel));
  ringBase.position.set(coreX, 0.075, 0);
  body.add(ringBase);
  const coreH = 0.36;
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, coreH, 24, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x9fb4c8, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
  );
  glass.position.set(coreX, 0.1 + coreH / 2, 0);
  body.add(glass);
  const fillMat = new THREE.MeshStandardMaterial({ color: CORE, emissive: CORE, emissiveIntensity: 1.2, roughness: 0.3, toneMapped: false });
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 1, 20).translate(0, 0.5, 0), fillMat);
  fill.position.set(coreX, 0.1, 0);
  fill.scale.y = 0.02;
  body.add(fill);
  // steel bands round the glass, and a cap
  for (const y of [0.1, 0.1 + coreH * 0.5, 0.1 + coreH]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.079, 0.008, 6, 24).rotateX(Math.PI / 2), steel);
    band.position.set(coreX, y, 0);
    body.add(band);
  }
  const top = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.04, 20), steel));
  top.position.set(coreX, 0.1 + coreH + 0.02, 0);
  body.add(top);
  // a pipe from the core into the housing
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.14, 10).rotateZ(Math.PI / 2), steel);
  pipe.position.set(0.12, 0.3, 0);
  body.add(pipe);

  // the beacon on the roof: blinks red when someone sabotages it
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffb020, toneMapped: false });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), beaconMat);
  beacon.position.set(0.1, 0.4, 0.12);
  body.add(beacon);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 6), steel);
  post.position.set(0.1, 0.375, 0.12);
  body.add(post);

  // the sign on the housing's long side
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.075), (() => { const m = signTex(); return new THREE.MeshStandardMaterial({ map: m, emissiveMap: m, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.35 }); })());
  sign.position.set(-0.06, 0.3, 0.1715);
  body.add(sign);
  const sign2 = sign.clone();
  sign2.position.z = -0.1715;
  sign2.rotation.y = Math.PI;
  body.add(sign2);

  // fuel drums by the back corner
  const drumMats = [0x8a2a1c, 0x2c4a6e].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.3, map: grimeTex() }));
  for (const [x, z, k] of [[-0.33, 0.2, 0], [-0.33, 0.27, 1], [-0.27, 0.25, 0]]) {
    const drum = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.085, 14), drumMats[k]));
    drum.position.set(x, 0.093, z);
    body.add(drum);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 4, 14).rotateX(Math.PI / 2), steel);
    rim.position.set(x, 0.12, z);
    body.add(rim);
  }

  // a small transformer with three insulators, on the front corner
  const tbox = shade(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.11, 0.08), new THREE.MeshStandardMaterial({ color: 0x5b6470, roughness: 0.6, metalness: 0.4, map: grimeTex() })));
  tbox.position.set(0.3, 0.105, -0.2);
  body.add(tbox);
  const ceramic = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.3 });
  for (let k = 0; k < 3; k++) {
    const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.05, 8), ceramic);
    ins.position.set(0.27 + k * 0.03, 0.185, -0.2);
    body.add(ins);
    for (let r = 0; r < 2; r++) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 10), ceramic);
      disc.position.set(0.27 + k * 0.03, 0.172 + r * 0.016, -0.2);
      body.add(disc);
    }
  }

  // cables off the pad, out to the city
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.6 });
  for (const [ax, az, bx, bz] of [[0.36, 0.12, 0.62, 0.34], [-0.3, -0.2, -0.58, -0.42], [0.1, -0.29, 0.22, -0.6]]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ax, 0.08, az),
      new THREE.Vector3((ax + bx) / 2, 0.06, (az + bz) / 2),
      new THREE.Vector3(bx, 0.012, bz),
    ]);
    const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.012, 6), cableMat);
    cable.receiveShadow = true;
    body.add(cable);
  }

  // at night: a warm light and a pool of light over the zones around it
  const light = new THREE.PointLight(0xffc46a, 0, poolR * 1.6, 1.2);
  light.position.set(0.15 * s, 1.1 * s, 0);
  root.add(light);
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(poolR, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: poolTex(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
  );
  pool.position.y = 0.006;
  pool.renderOrder = 2;
  root.add(pool);

  // sparks
  const sparkMat = new THREE.PointsMaterial({ map: sparkTex(), size: 0.09, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  let sparks = null;

  let fillNow = 0;
  let fillTo = 0;
  let night = 0;
  let hit = 0; // when it was last sabotaged (ms)

  const api = {
    obj: root,
    // 0..1: how full the generator is
    setFill(f) { fillTo = Math.max(0, Math.min(1, f)); },
    setNight(L) { night = L; },
    // someone sabotaged it: a shower of sparks and the beacon flashes red
    spark(t) {
      hit = t;
      if (sparks) { root.remove(sparks.pts); sparks.pts.geometry.dispose(); }
      const n = 46;
      const pos = new Float32Array(n * 3);
      const vel = [];
      for (let k = 0; k < n; k++) {
        pos[k * 3] = coreX * s;
        pos[k * 3 + 1] = (0.1 + coreH) * s;
        pos[k * 3 + 2] = 0;
        const a = Math.random() * Math.PI * 2;
        const up = 0.8 + Math.random() * 1.6;
        const out = 0.4 + Math.random() * 1.1;
        vel.push([Math.cos(a) * out, up, Math.sin(a) * out]);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, sparkMat);
      pts.renderOrder = 30;
      root.add(pts);
      sparks = { pts, vel, t0: t, last: t };
    },
    // one frame; returns true while it still needs frames (filling, sparks, night glow)
    tick(t) {
      let busy = false;
      const d = fillTo - fillNow;
      if (Math.abs(d) > 0.002) { fillNow += d * 0.08; busy = true; } else fillNow = fillTo;
      fill.scale.y = Math.max(0.02, fillNow) * coreH * 0.98;
      const pulse = 0.5 + 0.5 * Math.sin(t / 380);
      fillMat.emissiveIntensity = 0.6 + 1.8 * fillNow + 0.4 * pulse * fillNow;
      const since = t - hit;
      const alarm = hit && since < 2600;
      beaconMat.color.setHex(alarm && Math.floor(since / 160) % 2 ? 0xff2020 : 0xffb020);
      leds[2].visible = !alarm || Math.floor(since / 160) % 2 === 0;
      leds[0].visible = fillNow > 0.05;
      // the light: dark by day, the city's only light at night, stronger as it fills
      const glow = night * (0.5 + 0.5 * fillNow) * (alarm ? 0.55 + 0.45 * Math.abs(Math.sin(since / 70)) : 1);
      light.intensity = 60 * glow;
      pool.material.opacity = 0.95 * glow;
      if (night > 0) busy = true;
      if (alarm) busy = true;
      if (sparks) {
        const dt = Math.min(0.05, (t - sparks.last) / 1000);
        sparks.last = t;
        const p = sparks.pts.geometry.attributes.position;
        for (let k = 0; k < sparks.vel.length; k++) {
          const v = sparks.vel[k];
          v[1] -= 4.2 * dt;
          p.array[k * 3] += v[0] * dt * s;
          p.array[k * 3 + 1] = Math.max(0.02, p.array[k * 3 + 1] + v[1] * dt * s);
          p.array[k * 3 + 2] += v[2] * dt * s;
        }
        p.needsUpdate = true;
        const age = (t - sparks.t0) / 1300;
        sparkMat.opacity = Math.max(0, 1 - age);
        if (age >= 1) { root.remove(sparks.pts); sparks.pts.geometry.dispose(); sparks = null; } else busy = true;
      }
      return busy;
    },
  };
  return api;
}
