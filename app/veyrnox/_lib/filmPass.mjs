import { createPicturePass } from './filmPicture.mjs';
import { createRepairPass } from './filmRepair.mjs';

export function filmPass({ picture, repair }) {
  const grade = createPicturePass(picture);
  const fill = createRepairPass(repair);
  if (!grade || !fill) return grade || fill;
  return (ctx,w,h) => {
    grade(ctx,w,h);
    fill(ctx,w,h);
  };
}
