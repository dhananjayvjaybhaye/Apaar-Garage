const localPhotos = /^\/images\/(?:editorial\/)?(?:car|truck|bike)\.jpg$/;

const managedUpload = /^(\/api\/uploads\/|https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/(?:v\d+\/)?apaar-garage\/products\/)([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})-w(\d{1,4})\.webp$/i;

export function responsiveImage(source: string): string | null {
  const upload = managedUpload.exec(source);
  if (upload) {
    const [, directory, id, width] = upload;
    const smallerWidths = [320, 640].filter((size) => size < Number(width));
    if (!smallerWidths.length) return null;
    const base = directory.replace(/\/upload\/v\d+\//, '/upload/') + id;
    return [...smallerWidths.map((size) => base + '-w' + size + '.webp ' + size + 'w'),
      source + ' ' + width + 'w'].join(', ');
  }
  if (source === '/images/rc-sample.png') {
    return '/images/rc-sample-320.webp 320w, /images/rc-sample-640.webp 640w';
  }
  if (!localPhotos.test(source)) return null;
  const photo = source.slice(0, -4);
  return photo + '-320.webp 320w, ' + photo + '-640.webp 640w';
}
