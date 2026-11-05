import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { deleteAllPhotoFiles, deleteMyAccount, listAllPhotoFiles } from "./index";

/** An in-memory stand-in for the storage bucket, with the same list/remove behaviour (folders come back with a null id). */
function fake(files: string[], opts: { rpcError?: string; listError?: string } = {}) {
  const store = new Set(files);
  const rpcCalls: string[] = [];
  const client = {
    storage: {
      from: () => ({
        list: async (prefix: string, o: { limit: number; offset: number }) => {
          if (opts.listError) return { data: null, error: { message: opts.listError } };
          const children = new Map<string, { name: string; id: string | null }>();
          for (const f of store) {
            if (!f.startsWith(prefix + "/")) continue;
            const [first, ...more] = f.slice(prefix.length + 1).split("/");
            if (more.length === 0) children.set(first, { name: first, id: `id:${f}` });
            else if (!children.has(first)) children.set(first, { name: first, id: null });
          }
          const all = [...children.values()].sort((a, b) => a.name.localeCompare(b.name));
          return { data: all.slice(o.offset, o.offset + o.limit), error: null };
        },
        remove: async (paths: string[]) => {
          for (const p of paths) store.delete(p);
          return { data: [], error: null };
        },
      }),
    },
    rpc: async (name: string) => {
      rpcCalls.push(name);
      return opts.rpcError ? { data: null, error: { message: opts.rpcError } } : { data: null, error: null };
    },
  } as unknown as SupabaseClient;
  return { client, store, rpcCalls };
}

describe("photo file cleanup walks the whole user prefix", () => {
  it("finds a file at the root, in the known folders, and in folders nobody planned for", async () => {
    const { client } = fake([
      "u1/loose.png",
      "u1/meals/a.jpg",
      "u1/body/b.jpg",
      "u1/misc/deep/er/c.png",
      "u2/meals/not-mine.jpg",
    ]);
    expect((await listAllPhotoFiles(client, "u1")).sort()).toEqual(["u1/body/b.jpg", "u1/loose.png", "u1/meals/a.jpg", "u1/misc/deep/er/c.png"]);
  });

  it("deletes all of them, pages past 100 files, and never touches another user's files", async () => {
    const mine = Array.from({ length: 250 }, (_, i) => `u1/meals/f${String(i).padStart(3, "0")}.jpg`);
    const { client, store } = fake([...mine, "u1/loose.png", "u1/body/x.jpg", "u2/meals/keep.jpg"]);
    expect(await deleteAllPhotoFiles(client, "u1")).toBe(252);
    expect([...store]).toEqual(["u2/meals/keep.jpg"]);
  });

  it("reports zero for a user with no files, and surfaces storage errors", async () => {
    expect(await deleteAllPhotoFiles(fake([]).client, "u1")).toBe(0);
    await expect(deleteAllPhotoFiles(fake(["u1/a.jpg"], { listError: "storage down" }).client, "u1")).rejects.toThrow("storage down");
  });
});

describe("deleteMyAccount", () => {
  it("removes every file first, then calls the server function", async () => {
    const { client, store, rpcCalls } = fake(["u1/loose.png", "u1/meals/a.jpg"]);
    await deleteMyAccount(client, "u1");
    expect(store.size).toBe(0);
    expect(rpcCalls).toEqual(["delete_my_account"]);
  });

  it("does not call the server function if file cleanup fails (so nothing is half-deleted silently)", async () => {
    const { client, rpcCalls } = fake(["u1/a.jpg"], { listError: "storage down" });
    await expect(deleteMyAccount(client, "u1")).rejects.toThrow("storage down");
    expect(rpcCalls).toEqual([]);
  });

  it("says plainly when the photos were removed but the account could not be deleted", async () => {
    const { client } = fake(["u1/a.jpg", "u1/b.jpg"], { rpcError: "permission denied for table users" });
    await expect(deleteMyAccount(client, "u1")).rejects.toThrow(/2 stored photos were removed, but the account itself could not be deleted/);
    const none = fake([], { rpcError: "permission denied for table users" });
    await expect(deleteMyAccount(none.client, "u1")).rejects.toThrow("permission denied for table users");
  });
});
