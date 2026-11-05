import type { UserDb } from "./db";
import { demoError } from "./util";

// A stand-in for the private photo bucket. Uploaded photos are kept (downscaled) in this browser only. The sample photos are
// drawn on demand as clearly-labelled illustrations, so no real person's picture ships with the demo.

const MAX_EDGE = 720;
const MAX_STORED_CHARS = 450_000; // keeps a handful of photos well inside the browser's storage quota

export const SEED_PHOTO = /\/seed-[A-Za-z0-9._-]+\.svg$/;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Deterministic illustration for a seeded photo path. Path looks like `<user>/body/seed-front-2026-10-20.svg`. */
export function seedPhotoSvg(path: string): string {
  const name = path.split("/").pop() ?? "";
  const isBody = path.includes("/body/");
  const parts = name.replace(/\.svg$/, "").split("-").slice(1); // drop "seed"
  const label = parts.join(" ");
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  const body = isBody
    ? `<g fill="hsl(${hue} 55% 62% / .85)"><circle cx="200" cy="120" r="46"/><rect x="146" y="176" width="108" height="190" rx="46"/><rect x="104" y="184" width="36" height="150" rx="18"/><rect x="260" y="184" width="36" height="150" rx="18"/><rect x="152" y="352" width="46" height="170" rx="20"/><rect x="202" y="352" width="46" height="170" rx="20"/></g>`
    : `<g><circle cx="200" cy="300" r="140" fill="hsl(${hue} 40% 92% / .9)"/><circle cx="200" cy="300" r="104" fill="hsl(${hue} 55% 58% / .85)"/><circle cx="168" cy="276" r="30" fill="hsl(${(hue + 60) % 360} 60% 62%)"/><circle cx="236" cy="316" r="38" fill="hsl(${(hue + 120) % 360} 55% 55%)"/><circle cx="200" cy="344" r="22" fill="hsl(${(hue + 200) % 360} 60% 60%)"/></g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a0b2e"/><stop offset="1" stop-color="#0b0614"/></linearGradient></defs><rect width="400" height="600" fill="url(#g)"/>${body}<text x="200" y="560" fill="#d8b4fe" font-family="system-ui,sans-serif" font-size="20" text-anchor="middle">${esc(label)}</text><text x="200" y="584" fill="#ffffff88" font-family="system-ui,sans-serif" font-size="13" text-anchor="middle">DEMO ILLUSTRATION · not a real photo</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error ?? new Error("could not read the file"));
    fr.readAsDataURL(blob);
  });
}

async function downscale(dataUrl: string): Promise<string> {
  if (typeof document === "undefined" || !/^data:image\/(jpeg|png|webp)/.test(dataUrl)) return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("decode"));
      i.src = dataUrl;
    });
    const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return dataUrl; // jsdom or an undecodable format: keep the original
  }
}

type Data = ArrayBuffer | Blob | Uint8Array;
const toBlob = (d: Data, type: string): Blob => (d instanceof Blob ? d : new Blob([d as BlobPart], { type }));

export function createDemoStorage(getDb: () => { userId: string; db: UserDb; knownPaths: () => string[] } | null) {
  return {
    from(bucket: string) {
      const need = () => {
        const ctx = getDb();
        if (!ctx) throw demoError("Unauthorized", "401");
        if (bucket !== "private-photos") throw demoError("Bucket not found", "404");
        return ctx;
      };
      const wrap = async <T,>(fn: () => Promise<T> | T) => {
        try {
          return { data: await fn(), error: null };
        } catch (e) {
          return { data: null, error: e instanceof Error ? e : Object.assign(new Error((e as { message?: string }).message ?? "storage error"), e) };
        }
      };
      return {
        upload: (path: string, data: Data, opts: { contentType?: string; upsert?: boolean } = {}) =>
          wrap(async () => {
            const { userId, db, knownPaths } = need();
            if (!path.startsWith(`${userId}/`)) throw demoError("new row violates row-level security policy", "403");
            if (!opts.upsert && (path in db.files || knownPaths().includes(path))) throw demoError("The resource already exists", "409");
            const url = await downscale(await readAsDataUrl(toBlob(data, opts.contentType ?? "image/jpeg")));
            if (url.length > MAX_STORED_CHARS) throw demoError("That image is too large for the demo (it is stored in your browser). Try a smaller one.", "413");
            db.files[path] = url;
            return { path };
          }),
        createSignedUrls: (paths: string[], _seconds: number) =>
          wrap(() => {
            const { userId, db } = need();
            return paths.map((path) => {
              const own = path.startsWith(`${userId}/`);
              const url = own ? (path in db.files ? db.files[path] : SEED_PHOTO.test(path) ? seedPhotoSvg(path) : null) : null;
              return url ? { path, signedUrl: url, error: null } : { path, signedUrl: null, error: "Object not found" };
            });
          }),
        remove: (paths: string[]) =>
          wrap(() => {
            const { userId, db } = need();
            for (const p of paths) if (p.startsWith(`${userId}/`)) delete db.files[p];
            return paths.map((name) => ({ name }));
          }),
        list: (dir: string, opts: { limit?: number; offset?: number } = {}) =>
          wrap(() => {
            const { userId, db, knownPaths } = need();
            if (dir !== userId && !dir.startsWith(`${userId}/`)) return [];
            const prefix = dir + "/";
            const children = new Map<string, boolean>(); // name -> isFile
            for (const p of new Set([...Object.keys(db.files), ...knownPaths()])) {
              if (!p.startsWith(prefix)) continue;
              const rest = p.slice(prefix.length);
              const slash = rest.indexOf("/");
              if (slash < 0) children.set(rest, true);
              else if (!children.has(rest.slice(0, slash))) children.set(rest.slice(0, slash), false);
            }
            const all = [...children].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, isFile]) => ({ name, id: isFile ? `demo-${name}` : null }));
            const offset = opts.offset ?? 0;
            return all.slice(offset, offset + (opts.limit ?? 100));
          }),
      };
    },
  };
}
