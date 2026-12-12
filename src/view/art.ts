// 房间、武器和祝福的素材沿用内容 ID，Vite 在构建时生成相对地址。
const urls = import.meta.glob<string>('../art/*.webp', { eager: true, import: 'default' });
export const art: Record<string, HTMLImageElement> = {};
for (const [path, url] of Object.entries(urls)) {
  const name = path.slice('../art/'.length, -'.webp'.length);
  const image = new Image();
  image.src = url;
  art[name] = image;
}
