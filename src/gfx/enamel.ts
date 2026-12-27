import type { MeshStandardMaterial } from 'three';

/** Wear at the lip, an inset gasket and countersunk fasteners on broad panels.
 * In local units so it follows a moving arm or a hull on the turntable. The
 * derivative filter retires the detail before it can shimmer at game scale. */
export const enamel: MeshStandardMaterial['onBeforeCompile'] = sh => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 panel; varying vec4 vPlate;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlate = panel * 2.125;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec4 vPlate;')
    .replace('#include <opaque_fragment>', /* glsl */ `
      vec2 side = min(vPlate.xy, vPlate.zw);
      float d = min(side.x, side.y);
      vec2 spans = vPlate.xy + vPlate.zw;
      float breadth = min(spans.x, spans.y);
      float aa = max(.001, fwidth(d));
      float wide = smoothstep(.07,.17,breadth);
      float visible = smoothstep(.026,.089,breadth) * (1.-smoothstep(.007,.026,aa));
      float lip = 1.-smoothstep(.003-aa*.5,.003+aa*.5,d);
      float joint = 1.-smoothstep(.002,.004+aa*.45, abs(d-.012));
      float screw = 1.-smoothstep(.004,.007+aa*.35, length(side-.026));
      float shine = max(.12, normal.y*.46+normal.z*.32+.28);
      // A soft-box reflected across curved glazing and dark metal. No
      // screen-space coordinates or frame-dependent dithering.
      vec3 ray = reflect(-geometryViewDir, normal);
      float strip = 1. - smoothstep(.04,.22,abs(ray.y+.28*ray.x-.32));
      float horizon = smoothstep(-.5,.22,ray.y);
      float dark = 1.-smoothstep(.04,.24,diffuseColor.g);
      outgoingLight += vec3(.42,.66,1.) * (.009+.022*horizon+.12*strip) * (.3+.7*dark);
      outgoingLight *= 1.-visible*(.33*joint*wide + .62*screw*wide);
      outgoingLight += vec3(.66,.83,1.)*visible*shine*(.23*lip+.075*joint*smoothstep(.011,.017,d));
      #include <opaque_fragment>
    `);
};
