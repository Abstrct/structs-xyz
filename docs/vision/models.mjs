// Run from the project root with node docs/vision/models.mjs. No site or network needed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { build } from 'vite';
import { openBrowser } from '../../scripts/studio/cdp.mjs';

function renderModels(THREE, HomeModels) {
  const side = 512;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(side, side);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.07;
  const camera = new THREE.PerspectiveCamera(23, 1, .1, 25);
  camera.position.z = 10;
  const scene = new THREE.Scene();
  const models = new HomeModels(scene);
  const gl = renderer.getContext(), pixels = new Uint8Array(side * side * 4);
  const output = [];
  for (const type of [1, 3, 9, 10, 14, 15, 19]) {
    const model = { type, id: String(type), x: 256, y: 256, size: 338, built: true, online: true, working: true };
    let width, height;
    // Frame the hull and its lights together. Read the bounds, adjust the camera framing, then draw again.
    for (let pass = 0; pass < 3; pass++) {
      models.set([model], 'home');
      models.update(camera, 0, .65, true);
      if (!pass) scene.traverse(({ material: m }) => {
        if (!m?.isShaderMaterial || !m.uniforms.plume || m.userData.framed) return;
        // Fade lights at the edges of their quads. Give the sky's additive exhaust its own alpha.
        const gas = m.blending === THREE.AdditiveBlending;
        m.userData.framed = true;
        m.blending = THREE.NormalBlending;
        m.fragmentShader = m.fragmentShader.replace('#include <colorspace_fragment>', '#include <colorspace_fragment>\n' +
          (gas ? `vec3 c = gl_FragColor.rgb;
            float intensity = max(c.r, max(c.g, c.b));
            float alphaOut = intensity * (1. - smoothstep(.46, .995, abs(p.x)));
            gl_FragColor = vec4(c / max(.001, intensity), alphaOut);`
          : 'gl_FragColor.a *= 1. - smoothstep(.93, 1., length(p));'));
      });
      renderer.render(scene, camera);
      gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let l = side, r = 0, t = side, b = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 48) continue;
        const x = i / 4 % side, y = side - 1 - Math.floor(i / 4 / side);
        l = Math.min(x, l); r = Math.max(x, r); t = Math.min(t, y); b = Math.max(b, y);
      }
      width = r - l + 1; height = b - t + 1;
      const scale = .705 * side / Math.max(width, height);
      model.x = 256 - ((l + r + 1) / 2 - model.x) * scale;
      model.y = 256 - ((t + b + 1) / 2 - model.y) * scale;
      model.size *= scale;
      if (pass === 2 && (Math.abs(scale - 1) > .025 || Math.min(l, t, side - r, side - b) < 55))
        throw Error('Check framing for ' + type);
    }
    output.push({ type, width, height, webp: renderer.domElement.toDataURL('image/webp', .96) });
  }
  models.dispose();
  renderer.dispose();
  return output;
}

const bundle = await build({
  configFile: false, logLevel: 'error', publicDir: false,
  plugins: [{
    name: 'storyboard-models',
    resolveId(id) { if (id === 'models-entry') return '\0models-entry'; },
    load(id) {
      if (id === '\0models-entry') return `
        import * as THREE from 'three';
        import { HomeModels } from '/src/gfx/homeworld.ts';
        window.renderModels = () => (${renderModels})(THREE, HomeModels);
      `;
    },
  }],
  build: { write: false, rolldownOptions: { input: 'models-entry', output: { format: 'iife' } } },
});
const browser = await openBrowser({ w: 512, h: 512, dpr: 1 }, {
  flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  await browser.send('Network.setBlockedURLs', { urls: ['*'] });
  const results = await browser.evaluate(bundle.output[0].code + '\nwindow.renderModels()');
  if (browser.problems.length) throw Error(browser.problems.join('\n'));
  const folder = new URL('./models/', import.meta.url);
  mkdirSync(folder, { recursive: true });
  for (const { type, width, height, webp } of results) {
    if (!webp.startsWith('data:image/webp;base64,')) throw Error('No WebP encoder');
    const bytes = Buffer.from(webp.split(',')[1], 'base64');
    writeFileSync(new URL(type + '.webp', folder), bytes);
    console.log(type, width, height, bytes.length);
  }
} finally {
  await browser.close();
}
