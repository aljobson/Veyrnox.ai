// Whether the composer on this page holds a post that has not been sent or scheduled.
let unsaved = false;

export const setUnsavedPost = (value) => { unsaved = value; };
export const hasUnsavedPost = () => unsaved;
