import { checkDecodedSize, sniffImageType } from './photoWorkbench.mjs';

export function upscaleFits(slot, size) {
  if (!slot || !size || checkDecodedSize(size.width,size.height)) return false;
  const edge=Math.max(size.width,size.height);
  return !(slot.maxPixels && size.width*size.height>slot.maxPixels ||
    slot.maxSide && edge>slot.maxSide ||
    slot.minSide && Math.min(size.width,size.height)<slot.minSide ||
    slot.maxBytesExclusive && size.bytes>=slot.maxBytesExclusive);
}

export async function readUpscaleInput(file) {
  const type=sniffImageType(new Uint8Array(await file.slice(0,16).arrayBuffer()));
  if (!type || file.type!==type) throw Error('invalid');
  const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
  try {
    const {width,height}=bitmap;
    if(checkDecodedSize(width,height)) throw Error('invalid');
    return {width,height,bytes:file.size};
  } finally { bitmap.close(); }
}
