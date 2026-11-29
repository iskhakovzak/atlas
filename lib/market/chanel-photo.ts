const photoPath = /^\/images\/{1,2}t_one\/(?:[a-z0-9_.,:-]+\/){1,8}[a-z0-9_-]{4,220}\.(?:jpg|jpeg|png|webp)$/i;

export function isChanelPhotoPath(path: string) {
  return path.length <= 900 && !path.includes('..') && photoPath.test(path);
}
