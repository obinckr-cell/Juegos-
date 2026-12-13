// Posproceso: oclusión ambiental (sombras de contacto en pliegues y rincones), brillo suave en las luces,
// gradación de color con viñeta y la salida final con mapeo de tonos. Tiene niveles para bajar la carga.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, sat: { value: 1.12 }, vig: { value: 0.32 }, aspect: { value: 1 }, lift: { value: new THREE.Vector3(0.006, 0.004, 0.012) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: [
    'uniform sampler2D tDiffuse; uniform float sat; uniform float vig; uniform float aspect; uniform vec3 lift; varying vec2 vUv;',
    'void main(){',
    ' vec4 c = texture2D(tDiffuse, vUv);',
    ' float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));',
    ' c.rgb = max(mix(vec3(l), c.rgb, sat), 0.0);',
    // sombras un poco más frías y luces más cálidas, como en las películas animadas
    ' c.rgb += lift * (1.0 - smoothstep(0.0, 0.35, l));',
    ' c.rgb *= mix(vec3(1.0), vec3(1.03, 1.0, 0.96), smoothstep(0.4, 1.2, l));',
    ' vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);',
    ' c.rgb *= 1.0 - vig * smoothstep(0.35, 1.05, length(p));',
    ' gl_FragColor = c;',
    '}'
  ].join('\n')
};

export function makeGraphics(renderer, scene, camera) {
  const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  const rp = new RenderPass(scene, camera);
  const ao = new GTAOPass(scene, camera, 2, 2);
  ao.blendIntensity = 0.9;
  ao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.6, thickness: 1.2, scale: 1.15, samples: 12, distanceFallOff: 1 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
  // la oclusión se calcula a media resolución
  const aoSize = ao.setSize.bind(ao);
  ao.setSize = (w, h) => aoSize(Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5)));
  // sólo las mallas opacas cuentan para la oclusión: ni el cielo, ni partículas, ni efectos transparentes
  ao._overrideVisibility = function () {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      if (!o.visible) return;
      if (o.isPoints || o.isLine || o.isSprite || o.userData.noAO || (o.material && o.material.transparent)) { o.visible = false; cache.push(o); }
    });
  };
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.16, 0.55, 0.95);
  const grade = new ShaderPass(GradeShader);
  const out = new OutputPass();
  composer.addPass(rp); composer.addPass(ao); composer.addPass(bloom); composer.addPass(grade); composer.addPass(out);

  let tier = 0;
  function setTier(t) {
    tier = t;
    ao.enabled = t < 1;
    bloom.enabled = t < 3;
  }
  return {
    render() { composer.render(); },
    // el tamaño del lienzo lo fija el juego; aquí sólo el de esta vista (puede ser media pantalla)
    setSize(w, h, pr) {
      composer.setPixelRatio(pr); composer.setSize(w, h);
      grade.uniforms.aspect.value = w / h;
    },
    setTier, get tier() { return tier; }
  };
}

// Luz de ambiente tomada del propio cielo: reflejos y relleno suaves con los colores del escenario.
export function skyEnvironment(renderer, skyMaterial, groundColor) {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMaterial));
  const g = new THREE.Mesh(new THREE.CircleGeometry(90, 32), new THREE.MeshBasicMaterial({ color: groundColor }));
  g.rotation.x = -Math.PI / 2; g.position.y = -3; env.add(g);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(env, 0.03).texture;
  pm.dispose();
  return tex;
}
