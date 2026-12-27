import * as THREE from 'three';
import { hullGeometry } from '../../src/gfx/hull/recipes';
import { hullMaterial } from '../../src/gfx/hull/kit';
import { TYPES_BY_ID } from '../../src/data/catalogue';

window.sheet = ({ids, tile, cols, yaw, up, faction, poster}) => {
  const sheet = document.createElement('canvas');
  sheet.width = tile*cols;
  sheet.height = tile*Math.ceil(ids.length/cols);
  const g = sheet.getContext('2d');
  g.fillStyle = '#061127';
  g.fillRect(0,0,sheet.width,sheet.height);
  if (poster) {
    g.save();
    g.scale(tile,tile);
    g.fillStyle = '#7df3df';
    g.beginPath();
    for (const [x,y] of [[.08,.3],[.45,.3],[.62,.5],[.45,.7],[.08,.7],[.18,.6],[.39,.6],[.47,.5],[.39,.4],[.18,.4]]) g.lineTo(x,y);
    g.fill();
    g.font = 'italic 900 .226px Arial';
    g.fillStyle='#eff8ff';
    g.fillText('STRUCTS',.76,.525);
    g.fillStyle='#7df3df';
    g.font='bold .057px monospace';
    g.fillText('XYZ   /   FLEET & COLONY   /   22 MODELS',.78,.673);
    g.restore();
  }
  const renderer = new THREE.WebGLRenderer({alpha:true,preserveDrawingBuffer:true});
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setSize(tile*2,tile*2,false);
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xfff1dc,2.4), rim = new THREE.DirectionalLight(0x9fd8ff,2.2);
  key.position.set(-3,6,5);
  rim.position.set(4,3,-6);
  scene.add(new THREE.HemisphereLight(0xdce9ff,0x2e2a40,1.1),key,rim);
  const cam = new THREE.OrthographicCamera(-1,1,1,-1,.1,100);
  cam.position.z = 10;
  const mat = hullMaterial(faction);
  for (const [i,id] of ids.entries()) {
    const geo = hullGeometry(id).clone();
    geo.rotateY(-yaw);
    geo.rotateX(up);
    geo.center();
    geo.computeBoundingBox();
    const size = geo.boundingBox.getSize(new THREE.Vector3());
    const mesh = new THREE.Mesh(geo,mat);
    mesh.scale.setScalar(poster ? Math.min(1.79/size.x,1.5/size.y) : 1.81/Math.max(size.x,size.y));
    if (poster) mesh.position.y=-.08;
    scene.add(mesh);
    renderer.render(scene,cam);
    const slot = poster ? i+3 : i;
    const x = slot%cols*tile, y = Math.floor(slot/cols)*tile;
    const gradient = g.createRadialGradient(x+tile*.5,y+tile*.37,0,x+tile*.5,y+tile*.48,tile*.73);
    gradient.addColorStop(0,'#203b5a');
    gradient.addColorStop(1,'#07132a');
    g.fillStyle=gradient;
    g.fillRect(x,y,tile-1,tile-1);
    g.drawImage(renderer.domElement,x,y,tile,tile);
    g.fillStyle=poster?'#7df3df':'#bce0ff';
    g.font='bold '+Math.max(12,tile*.045)+'px monospace';
    g.fillText(('0'+id).slice(-2), x+tile*.04, y+tile*.075);
    if (poster) {
      g.fillStyle='#f0f6ff';
      g.font='italic 900 '+tile*.046+'px Arial';
      g.fillText(TYPES_BY_ID[id].type.toUpperCase(),x+tile*.13,y+tile*.076,tile*.83);
      g.fillStyle='#a3bdd5';
      g.font='bold '+tile*.034+'px monospace';
      g.fillText(TYPES_BY_ID[id].defaultCosmeticName.toUpperCase(),x+tile*.13,y+tile*.128);
    }
    scene.remove(mesh);
    geo.dispose();
  }
  renderer.dispose();
  return sheet.toDataURL('image/png');
};
