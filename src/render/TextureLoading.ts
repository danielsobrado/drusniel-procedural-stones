import * as THREE from 'three';

const pending = new WeakMap<THREE.Texture, Promise<void>>();

/** Start loading a texture that repeats; `textureReady` tells when it can be drawn. */
export function loadRepeatingTexture(
  url: string,
  { colorSpace, name = url }: { readonly colorSpace: THREE.ColorSpace; readonly name?: string }
): THREE.Texture {
  let finish = (): void => undefined;
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const texture = new THREE.TextureLoader().load(url, finish, undefined, () => {
    console.error(`Texture "${url}" could not be loaded.`);
    // A missing texture must not keep the whole scene waiting.
    finish();
  });
  texture.name = name;
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  pending.set(texture, ready);
  return texture;
}

/** Resolves once a texture has its image, or has failed to get one. */
export function textureReady(texture: THREE.Texture): Promise<void> {
  return pending.get(texture) ?? Promise.resolve();
}
