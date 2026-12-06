import * as THREE from '../../assets/vendor/three.module.min.js';
import { DICE_TEXTURES } from './dice-styles.js';

// The same locally bundled artwork is used for the material and its swatch.
// TextureLoader updates the material asynchronously when the image finishes
// loading; no external network requests are needed, including while offline.
export function createDiceTexture(kind) {
  const url = Object.hasOwn(DICE_TEXTURES, kind) && DICE_TEXTURES[kind].image;
  if (!url) return null;
  const texture = new THREE.TextureLoader().load(url, undefined, undefined, () => {});
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}
