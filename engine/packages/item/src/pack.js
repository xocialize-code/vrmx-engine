// Writing a .vrmxi (item core §2; VRMX-I §3, §14.5): the manifest first, then the model and the thumbnail, with zeroed
// timestamps; `files` filled in with each entry's size and SHA-256. vrmx-core's writeZip and sha256 are injected
// (AB-D-0249). A .vrmxw, with or without a world form, is vrmx-core's to write.

/**
 * @param {{ manifest: any, model: Uint8Array, thumbnail?: Uint8Array | null, vrmxaCore: any }} item
 * @returns {Promise<Uint8Array>}
 */
export async function packItem({ manifest, model, thumbnail = null, vrmxaCore }) {
  const m = structuredClone(manifest);
  const entries = [{ name: m.model.file, data: model }];
  if (thumbnail) entries.push({ name: m.thumbnail, data: thumbnail });
  m.files = [];
  for (const e of entries) m.files.push({ path: e.name, size: e.data.length, sha256: await vrmxaCore.sha256(e.data) });
  const json = new TextEncoder().encode(JSON.stringify(m, null, 1) + '\n');
  return vrmxaCore.writeZip([{ name: 'vrmxi.json', data: json }, ...entries]);
}
