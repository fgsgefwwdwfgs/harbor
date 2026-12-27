// BigWorld assets.bin prototype database reader.
// Works in browsers with Uint8Array/DataView and in Node.js.

(function (root) {
  'use strict';

  const TEXT_DECODER = new TextDecoder('utf-8');
  const HEADER_SIZE = 0x10;
  const VISUAL_ITEM_SIZE = 0x70;
  const MATERIAL_ITEM_SIZE = 0x78;
  const RENDER_SET_SIZE = 0x28;
  const LOD_SIZE = 0x10;
  // Korabli (Lesta) prototype blobs are identified by magic. Their record
  // tables are compact (records only); OOL arrays follow the record table.
  // See docs/assets-bin-format.md in Wows_Paragrams_Unpack.
  const LESTA_ITEMS = {
    0x5069c471: 0x88, // material
    0xd9bb9f4a: 0x40, // skeleton (".visual @name")
    0x480dc57b: 0x40, // visual
    0xa9576f28: 0x20, // model
    0xdf80cf54: 0x10,
    0xeb23e0af: 0x10,
    0x42e15336: 0x10,
    0xdfc8f8e0: 0x10,
    0xf64359aa: 0x10,
    0xace328c6: 0x28,
    0x42af895e: 0x1a0,
    0xcd880533: 0x210
  };
  const LESTA_VISUAL = 0x480dc57b;
  const LESTA_MATERIAL = 0x5069c471;
  const LESTA_MODEL = 0xa9576f28;
  const LESTA_SKELETON = 0xd9bb9f4a;

  function fail(message) {
    throw new Error(message);
  }

  function asBytes(input) {
    if (input instanceof Uint8Array) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    if (input instanceof ArrayBuffer) {
      return new Uint8Array(input);
    }
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(input)) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    fail('PrototypeDatabase expects an ArrayBuffer or Uint8Array');
  }

  function safeNumber(value, label) {
    const number = Number(value);
    if (!Number.isSafeInteger(number)) {
      fail(`${label} exceeds JavaScript safe integer range`);
    }
    return number;
  }

  class PrototypeDatabase {
    constructor(input, stringsOnly = false) {
      this.bytes = asBytes(input);
      this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
      this.textures = new Map();
      this._parseDatabase(stringsOnly);
    }

    _range(offset, size, label) {
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(size) || size < 0 || offset + size > this.bytes.byteLength) {
        fail(`${label || 'data'} out of bounds at 0x${Number(offset).toString(16)}`);
      }
    }

    _u8(offset, label) {
      this._range(offset, 1, label);
      return this.view.getUint8(offset);
    }

    _u16(offset, label) {
      this._range(offset, 2, label);
      return this.view.getUint16(offset, true);
    }

    _u32(offset, label) {
      this._range(offset, 4, label);
      return this.view.getUint32(offset, true);
    }

    _i64(offset, label) {
      this._range(offset, 8, label);
      return this.view.getBigInt64(offset, true);
    }

    _u64(offset, label) {
      this._range(offset, 8, label);
      return this.view.getBigUint64(offset, true);
    }

    _f32(offset, label) {
      this._range(offset, 4, label);
      return this.view.getFloat32(offset, true);
    }

    _resolve(base, relative, label) {
      const target = BigInt(base) + relative;
      if (target < 0n || target > BigInt(Number.MAX_SAFE_INTEGER)) {
        fail(`${label || 'relative pointer'} overflows file offset`);
      }
      return Number(target);
    }

    _readUtf8(offset, size, label) {
      this._range(offset, size, label);
      return TEXT_DECODER.decode(this.bytes.subarray(offset, offset + size)).replace(/\0$/, '');
    }

    _readArray(offset, count, stride, reader, label) {
      if (!Number.isSafeInteger(count) || count < 0 || count > 10000000) {
        fail(`${label || 'array'} count is invalid: ${count}`);
      }
      this._range(offset, count * stride, label);
      const result = new Array(count);
      for (let index = 0; index < count; index += 1) {
        result[index] = reader(offset + index * stride);
      }
      return result;
    }

    _parseDatabase(stringsOnly) {
      this._range(0, HEADER_SIZE, 'assets.bin header');
      if (this._u32(0) !== 0x42574442) fail('invalid assets.bin magic');
      if (this._u32(4) !== 0x01010000) fail('unsupported assets.bin version');

      const body = HEADER_SIZE;
      this.stringCapacity = this._u32(body);
      this.stringBuckets = this._resolve(body, this._i64(body + 8), 'string bucket pointer');
      this.stringValues = this._resolve(body, this._i64(body + 16), 'string value pointer');
      this.stringDataSize = this._u32(body + 24);
      this.stringData = this._resolve(body, this._i64(body + 32), 'string data pointer');
      this._range(this.stringBuckets, this.stringCapacity * 8, 'string buckets');
      this._range(this.stringValues, this.stringCapacity * 4, 'string values');
      this._range(this.stringData, this.stringDataSize, 'string data');
      if (stringsOnly) return;

      const resourceMap = body + 0x28;
      this.resourceCapacity = this._u32(resourceMap);
      this.resourceBuckets = this._resolve(resourceMap, this._i64(resourceMap + 8), 'resource bucket pointer');
      this.resourceValues = this._resolve(resourceMap, this._i64(resourceMap + 16), 'resource value pointer');
      this._range(this.resourceBuckets, this.resourceCapacity * 16, 'resource buckets');
      this._range(this.resourceValues, this.resourceCapacity * 4, 'resource values');

      const pathsHeader = body + 0x40;
      this.pathCount = this._u32(pathsHeader);
      const pathsOffset = this._resolve(pathsHeader, this._i64(pathsHeader + 8), 'path storage pointer');
      this._parsePaths(pathsOffset);

      this.databaseCount = this._u32(body + 0x50);
      const databaseTable = this._resolve(body, this._i64(body + 0x58), 'database table pointer');
      this._parseBlobs(databaseTable);
    }

    _parsePaths(offset) {
      const entrySize = 0x20;
      this._range(offset, this.pathCount * entrySize, 'path storage');
      this.paths = new Array(this.pathCount);
      this.pathIndexById = new Map();

      for (let index = 0; index < this.pathCount; index += 1) {
        const entry = offset + index * entrySize;
        const id = this._u64(entry);
        const parent = this._u64(entry + 8);
        const nameSize = this._u32(entry + 0x10);
        const namePointer = this._i64(entry + 0x18);
        let name = '';
        if (nameSize) {
          const nameOffset = this._resolve(entry + 0x10, namePointer, 'path name pointer');
          name = this._readUtf8(nameOffset, nameSize, 'path name');
        }
        this.paths[index] = { id, parent, name, full: null };
        this.pathIndexById.set(id, index);
      }

      this.byName = new Map();
      this.byLeaf = new Map();
      for (let index = 0; index < this.paths.length; index += 1) {
        const full = this._buildPath(index);
        this.paths[index].full = full;
        this._addIndex(this.byName, full.toLowerCase(), index);
        const slash = full.lastIndexOf('/');
        this._addIndex(this.byLeaf, full.slice(slash + 1).toLowerCase(), index);
      }
    }

    _addIndex(map, key, index) {
      if (!key) return;
      const existing = map.get(key);
      if (existing) existing.push(index);
      else map.set(key, [index]);
    }

    _buildPath(start) {
      if (this.paths[start].full !== null) return this.paths[start].full;
      const chain = [];
      const visited = new Set();
      let current = start;
      while (current >= 0 && current < this.paths.length && !visited.has(current)) {
        const entry = this.paths[current];
        if (entry.full !== null) {
          chain.push(entry.full);
          break;
        }
        visited.add(current);
        if (entry.name) chain.push(entry.name);
        if (entry.parent === 0n) break;
        current = this.pathIndexById.has(entry.parent) ? this.pathIndexById.get(entry.parent) : -1;
      }
      chain.reverse();
      return chain.filter(Boolean).join('/');
    }

    _parseBlobs(tableOffset) {
      const descriptorSize = 0x18;
      this._range(tableOffset, this.databaseCount * descriptorSize, 'database descriptors');
      this.blobs = new Array(this.databaseCount);
      for (let index = 0; index < this.databaseCount; index += 1) {
        const descriptor = tableOffset + index * descriptorSize;
        const size = this._u32(descriptor + 8);
        let dataOffset = 0;
        let count = 0;
        if (size) {
          // The data relptr is relative to the descriptor start, not its field.
          dataOffset = this._resolve(descriptor, this._i64(descriptor + 0x10), 'prototype blob pointer');
          this._range(dataOffset, size, 'prototype blob');
          this._range(dataOffset, 16, 'prototype blob header');
          count = safeNumber(this._u64(dataOffset), 'prototype count');
        }
        this.blobs[index] = {
          magic: this._u32(descriptor),
          checksum: this._u32(descriptor + 4),
          size,
          offset: dataOffset,
          count
        };
      }
    }

    _stringById(id) {
      const capacity = this.stringCapacity;
      if (!capacity) return '';
      const numericId = typeof id === 'bigint' ? safeNumber(id, 'string ID') : id;
      let slot = numericId % capacity;
      for (let probe = 0; probe < capacity; probe += 1) {
        const bucket = this.stringBuckets + ((slot + probe) % capacity) * 8;
        const key = this._u32(bucket);
        const sentinel = this._u32(bucket + 4);
        if (!key && !sentinel) return '';
        if (key === numericId) {
          const stringOffset = this._u32(this.stringValues + ((slot + probe) % capacity) * 4);
          if (stringOffset >= this.stringDataSize) return '';
          const start = this.stringData + stringOffset;
          let end = start;
          while (end < this.stringData + this.stringDataSize && this._u8(end)) end += 1;
          return this._readUtf8(start, end - start, 'string value');
        }
      }
      return '';
    }

    // Resolve the u32 mapping IDs stored by .geometry and .visual files.
    // The offsets map is keyed by the same MurmurHash3 IDs, so this is an
    // exact lookup when the ID has a corresponding string-table entry.
    stringById(id) {
      if (typeof id === 'bigint') {
        if (id < 0n || id > 0xffffffffn) return '';
        return this._stringById(id);
      }
      if (!Number.isInteger(id) || id < 0 || id > 0xffffffff) return '';
      return this._stringById(id);
    }

    // Return names for geometry mapping IDs without requiring a Visual record.
    // `vertices` and `indices` may be arrays, Sets, or any iterable of IDs.
    geometryMappings(vertices, indices) {
      const resolve = (values) => Array.from(values || [], (id) => ({
        id: typeof id === 'bigint' ? id.toString() : id,
        name: this.stringById(id)
      }));
      return { vertices: resolve(vertices), indices: resolve(indices) };
    }

    // Compactly enumerate only geometry mapping names. The returned objects
    // are suitable for JSON serialization and do not copy the whole string
    // table. `kind` is either `vertices` or `indices`.
    *geometryStrings() {
      for (const item of this.strings()) {
        const match = /^(.*?)(?:_lod(\d+))?Shape\.(vertices|indices)$/i.exec(item.name);
        if (!match) continue;
        yield {
          id: item.id,
          name: item.name,
          stem: match[1],
          lod: match[2] === undefined ? null : Number(match[2]),
          kind: match[3].toLowerCase()
        };
      }
    }

    // Pair vertex/index mapping names and keep the finest available LOD for
    // each Shape stem (LOD0 is finer than LOD1, etc.; unnumbered is finest).
    geometryPairs(options) {
      const wanted = options && options.prefix ? String(options.prefix).toLowerCase() : '';
      const groups = new Map();
      for (const item of this.geometryStrings()) {
        if (wanted && !item.stem.toLowerCase().startsWith(wanted)) continue;
        const key = `${item.stem.toLowerCase()}|${item.lod === null ? 'base' : item.lod}`;
        let group = groups.get(key);
        if (!group) {
          group = { stem: item.stem, lod: item.lod, vertices: null, indices: null };
          groups.set(key, group);
        }
        group[item.kind] = { id: item.id, name: item.name };
      }
      const best = new Map();
      for (const group of groups.values()) {
        if (!group.vertices || !group.indices) continue;
        const key = group.stem.toLowerCase();
        const rank = group.lod === null ? -1 : group.lod;
        const previous = best.get(key);
        if (!previous || rank < previous._rank) {
          group._rank = rank;
          best.set(key, group);
        }
      }
      return Array.from(best.values(), (group) => {
        delete group._rank;
        return group;
      });
    }

    // Enumerate the string table lazily. This avoids constructing a second
    // copy of the complete string pool in browser memory.
    *strings(filter) {
      const wanted = filter ? String(filter).toLowerCase() : '';
      const seen = new Set();
      for (let slot = 0; slot < this.stringCapacity; slot += 1) {
        const bucket = this.stringBuckets + slot * 8;
        const id = this._u32(bucket);
        const sentinel = this._u32(bucket + 4);
        if (!id || !sentinel || seen.has(id)) continue;
        const name = this._stringById(id);
        if (name && (!wanted || name.toLowerCase().includes(wanted))) {
          seen.add(id);
          yield { id, name };
        }
      }
    }

    _resourcePrototype(id) {
      const capacity = this.resourceCapacity;
      if (!capacity) return null;
      const initial = Number(id % BigInt(capacity));
      for (let probe = 0; probe < capacity; probe += 1) {
        const slot = (initial + probe) % capacity;
        const bucket = this.resourceBuckets + slot * 16;
        const key = this._u64(bucket);
        const sentinel = this._u64(bucket + 8);
        if (key === 0n && sentinel === 0n) return null;
        if (key === id) return this._u32(this.resourceValues + slot * 4);
      }
      return null;
    }

    _candidates(query,leaf) {
      return (this.byName.get(query) || this.byLeaf.get(leaf) || []).map(i=>this.paths[i]);
    }

    _resolveName(name, wantMagic) {
      const query = String(name).replace(/\\/g, '/').toLowerCase();
      const leaf = query.slice(query.lastIndexOf('/') + 1);
      const candidates = this._candidates(query,leaf);
      // A leaf such as "X_Bow.visual" exists both as a visual prototype and as
      // a skeleton prototype ("@X_Bow.visual"). Pick the one matching the
      // requested resource kind, otherwise the first skeleton hides the mesh.
      if (wantMagic === undefined) {
        wantMagic = /\.visual$/i.test(query) ? LESTA_VISUAL
          : /\.mfm$/i.test(query) ? LESTA_MATERIAL
          : /\.model$/i.test(query) ? LESTA_MODEL : null;
      }
      for (const path of candidates) {
        if (path.full.toLowerCase().endsWith(query)) {
          const flat = this._resourcePrototype(path.id);
          if (flat === null) continue;
          const blobIndex = flat & 0xff;
          if ((blobIndex & 3) !== 0) continue;
          const indexInDatabase = blobIndex / 4;
          if (indexInDatabase >= this.blobs.length) continue;
          const blob = this.blobs[indexInDatabase];
          // Both formats encode the record index in the upper 24 bits and
          // the blob index (times four) in the low byte.
          const recordIndex = flat >>> 8;
          const lesta = Object.prototype.hasOwnProperty.call(LESTA_ITEMS, blob.magic);
          if (lesta && wantMagic && blob.magic !== wantMagic) continue;
          if (recordIndex >= blob.count) continue;
          return { blobIndex: indexInDatabase, recordIndex, flat, format: lesta ? 'lesta' : 'wg', path: path.full };
        }
      }
      return null;
    }

    _record(location, itemSize) {
      const blob = this.blobs[location.blobIndex];
      if (!blob) fail('prototype blob index out of range');
      if (location.recordIndex >= blob.count) fail('prototype record index out of range');
      const offset = blob.offset + 16 + location.recordIndex * itemSize;
      this._range(offset, itemSize, 'prototype record');
      return { blob, offset };
    }

    _pathById(id) {
      const index = this.pathIndexById.get(id);
      return index === undefined ? '' : this.paths[index].full;
    }

    // Korabli skeletons ("@..._ports.visual" etc.) carry the node tables used
    // to mount guns and equipment. Returns null when no such skeleton exists;
    // a malformed record throws so callers can surface a visible warning.
    skeleton(name) {
      const location = this._resolveName(name, LESTA_SKELETON);
      if (!location) return null;
      if (location.format !== 'lesta') return null;
      return this._lestaSkeleton(location);
    }

    _lestaSkeleton(location) {
      const record = this._record(location, LESTA_ITEMS[LESTA_SKELETON]);
      const base = record.offset;
      const blob = record.blob;
      const blobEnd = blob.offset + blob.size;
      const count = this._u32(base);
      if (count > 100000) fail('skeleton node count is invalid: ' + count);
      const arrayAt = (field, stride, label) => {
        const pointer = this._resolve(base, this._i64(base + field), label + ' pointer');
        if (pointer < base || pointer + count * stride > blobEnd) fail(label + ' outside skeleton blob');
        return pointer;
      };
      const namePointer = arrayAt(0x18, 4, 'skeleton names');
      const matrixPointer = arrayAt(0x20, 64, 'skeleton matrices');
      const parentPointer = arrayAt(0x38, 2, 'skeleton parents');
      const nodes = new Array(count);
      for (let index = 0; index < count; index += 1) {
        // Column-major 4x4, same order as THREE.Matrix4.fromArray expects.
        const matrix = new Array(16);
        for (let i = 0; i < 16; i += 1) matrix[i] = this._f32(matrixPointer + index * 64 + i * 4);
        const parent = this._u16(parentPointer + index * 2);
        nodes[index] = {
          name: this.stringById(this._u32(namePointer + index * 4)),
          parent: parent === 0xffff ? null : parent,
          matrix,
          index
        };
      }
      return { nodes, path: location.path };
    }

    visual(name) {
      const location = this._resolveName(name);
      if (!location) fail(`visual not found: ${name}`);
      if (location.format === 'lesta') return this._lestaVisual(location);
      const record = this._record(location, VISUAL_ITEM_SIZE);
      const base = record.offset;
      const nodeCount = this._u32(base, 'visual node count');
      const nameMapNameIds = this._readArrayAt(base, 0x08, nodeCount, 4, (p) => this._u32(p), 'visual name map');
      const nameMapNodeIds = this._readArrayAt(base, 0x10, nodeCount, 2, (p) => this._u16(p), 'visual node map');
      const nameIds = this._readArrayAt(base, 0x18, nodeCount, 4, (p) => this._u32(p), 'visual names');
      const matrices = this._readArrayAt(base, 0x20, nodeCount, 64, (p) => {
        const matrix = new Array(16);
        for (let i = 0; i < 16; i += 1) matrix[i] = this._f32(p + i * 4, 'visual matrix');
        return matrix;
      }, 'visual matrices');
      const parents = this._readArrayAt(base, 0x28, nodeCount, 2, (p) => this._u16(p), 'visual parents');
      const nodes = nameIds.map((id, index) => ({
        name: this._stringById(id),
        parent: parents[index] === 0xffff ? null : parents[index],
        matrix: matrices[index],
        index
      }));

      const renderSetCount = this._u16(base + 0x3a, 'render set count');
      const renderSetsOffset = this._resolve(base, this._i64(base + 0x60), 'render set pointer');
      const sets = [];
      this._range(renderSetsOffset, renderSetCount * RENDER_SET_SIZE, 'render sets');
      for (let index = 0; index < renderSetCount; index += 1) {
        const set = renderSetsOffset + index * RENDER_SET_SIZE;
        const nodeCountInSet = this._u8(set + 0x19, 'render set node count');
        const nodePointer = this._resolve(set, this._i64(set + 0x20), 'render set node pointer');
        const nodeIds = this._readArray(nodePointer, nodeCountInSet, 4, (p) => this._u32(p), 'render set nodes');
        sets.push({
          label: this._stringById(BigInt(this._u32(set))),
          mat: this._stringById(BigInt(this._u32(set + 4))),
          v: this._u32(set + 8),
          i: this._u32(set + 12),
          materialPath: this._pathById(this._u64(set + 16)),
          skinned: this._u8(set + 0x18) !== 0,
          nodes: nodeIds.map((id) => this._stringById(BigInt(id)))
        });
      }

      const lodCount = this._u8(base + 0x3c, 'LOD count');
      const lodPointer = this._resolve(base, this._i64(base + 0x68), 'LOD pointer');
      const lods = [];
      this._range(lodPointer, lodCount * LOD_SIZE, 'LODs');
      for (let index = 0; index < lodCount; index += 1) {
        const lod = lodPointer + index * LOD_SIZE;
        const setCount = this._u16(lod + 6, 'LOD render set count');
        const setPointer = this._resolve(lod, this._i64(lod + 8), 'LOD render set pointer');
        const setIds = this._readArray(setPointer, setCount, 4, (p) => this._u32(p), 'LOD render sets');
        lods.push({
          extent: this._f32(lod, 'LOD extent'),
          castsShadow: this._u8(lod + 4, 'LOD shadow flag') !== 0,
          sets: setIds.map((id) => this._stringById(BigInt(id)))
        });
      }

      return {
        geometry: this._pathById(this._u64(base + 0x30)),
        sets,
        nodes,
        lods,
        lod0: lods[0] || null,
        underwater: this._u8(base + 0x38) !== 0,
        abovewater: this._u8(base + 0x39) !== 0,
        boundingBox: {
          min: [this._f32(base + 0x40), this._f32(base + 0x44), this._f32(base + 0x48)],
          max: [this._f32(base + 0x50), this._f32(base + 0x54), this._f32(base + 0x58)]
        },
        path: location.path
      };
    }

    _readArrayAt(base, relativeOffset, count, stride, reader, label) {
      const pointer = this._resolve(base, this._i64(base + relativeOffset), `${label} pointer`);
      return this._readArray(pointer, count, stride, reader, label);
    }

    _readArray(offset, count, stride, reader, label) {
      if (!Number.isSafeInteger(count) || count < 0 || count > 10000000) fail(`${label} count is invalid`);
      this._range(offset, count * stride, label);
      const result = new Array(count);
      for (let index = 0; index < count; index += 1) result[index] = reader(offset + index * stride);
      return result;
    }

    // ---- Korabli (Lesta) binary prototypes --------------------------------
    // Visual records are 0x40 bytes: geometry/primitives selfIds, the render
    // set count and a record-relative pointer to the out-of-line set array.
    // The out-of-line area is scanned for ".vertices" string IDs; each hit is
    // a 0x50-byte render set (see uncode_assets/decoders.py::_visual_render_sets).
    _lestaVisual(location) {
      const record = this._record(location, LESTA_ITEMS[LESTA_VISUAL]);
      const base = record.offset;
      const blob = record.blob;
      const blobEnd = blob.offset + blob.size;
      const count = Number(this._u64(base + 0x30));
      const rel = Number(this._u64(base + 0x38));
      const geometry = this._pathById(this._u64(base + 0x20));
      const primitives = this._pathById(this._u64(base + 0x28));
      const result = { geometry, primitives, sets: [], nodes: [], lods: [], lod0: null, path: location.path };
      if (!count || !rel) return result;
      if (!Number.isSafeInteger(count) || count > 100000) fail('visual render set count is invalid');
      let start = base + rel;
      if (start < base || start + 0x50 > blobEnd) fail('visual render set pointer out of range');
      let end = blobEnd;
      const next = base + LESTA_ITEMS[LESTA_VISUAL];
      if (next + 0x40 <= blobEnd) {
        const nextRel = Number(this._u64(next + 0x38));
        if (nextRel > 0 && next + nextRel > start && next + nextRel <= blobEnd) end = next + nextRel;
      }
      for (let off = start; off + 0x50 <= end && result.sets.length < count; off += 4) {
        const vid = this._u32(off);
        if (!vid) continue;
        const vertices = this.stringById(vid);
        if (!vertices.endsWith('.vertices')) continue;
        const iid = this._u32(off + 4);
        const matName = this.stringById(this._u32(off + 8));
        const skinned = this._u8(off + 0x0c) !== 0;
        const nodeCount = this._u8(off + 0x0d);
        const mfmId = this._u64(off + 0x20);
        const nodesRel = this._u32(off + 0x28);
        const mfm = this._pathById(mfmId);
        const nodes = [];
        if (nodesRel && nodeCount && nodeCount <= 64) {
          for (let i = 0; i < nodeCount; i += 1) {
            const p = off + nodesRel + i * 4;
            if (p < base || p + 4 > end) break;
            nodes.push(this.stringById(this._u32(p)));
          }
        }
        result.sets.push({
          label: vertices.slice(0, -9), v: vid, i: iid,
          mat: mfm || matName, matName, materialPath: mfm, nodes, skinned,
          underwater: false, damage: /_crack|_lod|razlom/i.test(vertices + ' ' + matName)
        });
      }
      if (!result.sets.length) fail('visual has no readable render sets: ' + location.path);
      return result;
    }

    // Material records are 0x88 bytes; property names, type indices and typed
    // value arrays are out-of-line (stored after the record table). Every
    // pointer is relative to the record start. The effect path and typed controls
    // determine which material response to use for native ships.
    _lestaMaterial(location) {
      const record = this._record(location, LESTA_ITEMS[LESTA_MATERIAL]);
      const base = record.offset;
      const blobEnd = record.blob.offset + record.blob.size;
      const size = blobEnd - base;
      const u16 = (p) => this._u16(base + p);
      const u64 = (p) => this._u64(base + p);
      const count = this._u16(base);
      const flags = u16(2);
      const shader = this._u32(base + 8);
      const namesPtr = Number(u64(0x18));
      const typesPtr = Number(u64(0x20));
      const ptrs = [];
      for (let i = 0; i < 9; i += 1) ptrs.push(Number(u64(0x30 + i * 8)));
      const hash = u64(0x78);
      const result = { path: location.path, shaderPath: this._pathById(hash), properties: [], textures: {}, values: {}, shader: '0x' + shader.toString(16).padStart(8, '0'), hash: '0x' + hash.toString(16).padStart(16, '0'), flags };
      if (!count || !namesPtr || !typesPtr) return result;
      if (count > 4096 || namesPtr + count * 4 > size || typesPtr + count * 2 > size) fail('material property tables out of range: ' + location.path);
      // End of the out-of-line area: the start of the next record's OOL data.
      let oolEnd = null;
      for (let k = 1; k <= 8; k += 1) {
        const off = k * LESTA_ITEMS[LESTA_MATERIAL];
        if (off + LESTA_ITEMS[LESTA_MATERIAL] > size) break;
        let min = 0;
        const add = (p) => { if (p > 0 && p < size && (!min || p < min)) min = p; };
        add(Number(u64(off + 0x18)));
        add(Number(u64(off + 0x20)));
        for (let t = 0; t < 9; t += 1) add(Number(u64(off + 0x30 + t * 8)));
        if (min) { oolEnd = off + min; break; }
      }
      const starts = new Set();
      for (const p of ptrs) if (p > 0 && p < size) starts.add(p);
      if (namesPtr) starts.add(namesPtr);
      if (typesPtr) starts.add(typesPtr);
      const sorted = Array.from(starts).sort((a, b) => a - b);
      const chunkEnd = (s) => { for (const x of sorted) if (x > s) return x; return oolEnd !== null ? oolEnd : size; };
      const elem = [1, 4, 4, 4, 8, 8, 12, 16, 64];
      const byType = new Map();
      const typeIdx = new Array(count);
      for (let i = 0; i < count; i += 1) {
        const ti = u16(typesPtr + i * 2);
        typeIdx[i] = ti;
        const t = ti & 15;
        if (!byType.has(t)) byType.set(t, []);
        byType.get(t).push([ti >>> 4, i]);
      }
      const lengths = new Array(count).fill(1);
      for (const [t, items] of byType) {
        items.sort((a, b) => a[0] - b[0]);
        const n = items.length;
        for (let j = 0; j < n; j += 1) {
          const [pidx, i] = items[j];
          let length = 1;
          if (j + 1 < n) length = items[j + 1][0] - pidx;
          else if (elem[t] && ptrs[t] && oolEnd !== null) {
            const avail = chunkEnd(ptrs[t]) - (ptrs[t] + pidx * elem[t]);
            length = avail > 0 ? Math.floor(avail / elem[t]) : 1;
          } else if (n > 1) length = items[n - 1][0] - items[n - 2][0];
          lengths[i] = Math.max(0, Math.min(length, 4096));
        }
      }
      const f32 = (p) => this._f32(base + p);
      for (let i = 0; i < count; i += 1) {
        const ti = typeIdx[i];
        const type = ti & 15;
        const pidx = ti >>> 4;
        const name = this.stringById(this._u32(base + namesPtr + i * 4));
        const ptr = ptrs[type] || 0;
        const prop = { name, type, index: pidx, length: lengths[i] };
        if (ptr > 0 && ptr < size) {
          const off = ptr + pidx * elem[type];
          if (off + elem[type] <= size) {
            if (type === 4) {
              const id = this._u64(base + off);
              prop.path = this._pathById(id);
              prop.value = '0x' + id.toString(16);
            } else if (type === 2 || type === 3) {
              prop.value = f32(off);
            } else if (type === 0) {
              prop.value = this._u8(base + off) !== 0;
            } else if (type === 1) {
              prop.value = this._u32(base + off) | 0;
            } else if (type === 7) {
              prop.value = [0, 4, 8, 12].map(delta => f32(off + delta));
            }
          }
        }
        result.properties.push(prop);
        if (type === 4 && prop.path) result.textures[name] = prop.path;
        else if (type === 4 && prop.value && prop.value !== '0x0') result.textures[name] = prop.path || prop.value;
        if (type !== 4 && prop.value !== undefined) result.values[name] = prop.value;
      }
      return result;
    }

    material(name) {
      const location = this._resolveName(name);
      if (!location) fail(`material not found: ${name}`);
      if (location.format === 'lesta') return this._lestaMaterial(location);
      const record = this._record(location, MATERIAL_ITEM_SIZE);
      const base = record.offset;
      const count = this._u16(base, 'material property count');
      const namesPointer = this._u64(base + 0x10);
      const typesPointer = this._u64(base + 0x18);
      const names = namesPointer === 0n ? 0 : this._resolve(base, namesPointer, 'material name pointer');
      const types = typesPointer === 0n ? 0 : this._resolve(base, typesPointer, 'material type pointer');
      const pointers = [];
      for (let index = 0; index < 9; index += 1) {
        const pointer = this._u64(base + 0x20 + index * 8);
        pointers.push(pointer === 0n ? 0 : this._resolve(base, pointer, 'material value pointer'));
      }
      const sizes = [1, 4, 4, 4, 8, 8, 12, 16, 64];
      const properties = [];
      if (count && (!names || !types)) fail('material property tables are missing');
      this._range(names, count * 4, 'material names');
      this._range(types, count * 2, 'material types');
      for (let index = 0; index < count; index += 1) {
        const nameHash = this._u32(names + index * 4);
        const typeIndex = this._u16(types + index * 2);
        const type = typeIndex & 0xf;
        const arrayIndex = typeIndex >>> 4;
        if (type > 8) fail(`invalid material property type ${type}`);
        const valueOffset = pointers[type] + arrayIndex * sizes[type];
        let value;
        if (pointers[type] === 0) value = null;
        else if (type === 0) value = this._u8(valueOffset) !== 0;
        else if (type === 1) value = this.view.getInt32(valueOffset, true);
        else if (type === 2 || type === 3) value = this._f32(valueOffset);
        else if (type === 4) value = this._u64(valueOffset).toString();
        else {
          value = new Array(sizes[type] / 4);
          for (let component = 0; component < value.length; component += 1) value[component] = this._f32(valueOffset + component * 4);
        }
        const property = { nameHash, type, index: arrayIndex, value };
        if (type === 4) property.texturePath = this._pathById(BigInt(value));
        properties.push(property);
      }
      return {
        properties,
        shader: this._u32(base + 4),
        flags: this._u16(base + 2),
        hash: this._u64(base + 0x68).toString(),
        path: location.path
      };
    }
  }

  // In the viewer, keep offsets into assets.bin instead of materializing about
  // 700k paths, two copies of each string and three JS maps. IDs use open
  // addressing. Repeated leaf names use chains in original file order.
  class ShipPrototypeDatabase extends PrototypeDatabase {
    _parsePaths(offset) {
      this._range(offset,this.pathCount*32,'path storage');
      this.pathStart=offset;
      const size=2**Math.ceil(Math.log2(Math.max(2,this.pathCount*1.5)));
      this.mask=size-1;
      this.ids=new Uint32Array(size);
      this.names=new Uint32Array(size);
      this.nextName=new Uint32Array(this.pathCount);
      const data=this.bytes;
      for(let i=this.pathCount-1;i>=0;i--){
        const at=offset+32*i;
        let slot=this._u32(at)&this.mask;
        while(this.ids[slot])slot=(slot+1)&this.mask;
        this.ids[slot]=i+1;
        const len=this._u32(at+16);
        if(!len)continue;
        const p=at+16+Number(this._i64(at+24));
        this._range(p,len,'path name');
        const end=p+len-(data[p+len-1]===0?1:0);
        let hash=0;
        for(let j=p;j<end;j++){
          const c=data[j];
          hash=Math.imul(hash,31)+(c>=65&&c<=90?c+32:c);
        }
        slot=hash&this.mask;
        this.nextName[i]=this.names[slot];
        this.names[slot]=i+1;
      }
    }

    _entryFor(id) {
      for(let s=Number(id&BigInt(this.mask));this.ids[s];s=(s+1)&this.mask){
        const at=this.pathStart+(this.ids[s]-1)*32;
        if(this._u64(at)===id)return at;
      }
      return -1;
    }

    _nameAt(at) {
      const len=this._u32(at+16);
      return len?this._readUtf8(at+16+Number(this._i64(at+24)),len,'path name'):'';
    }

    _pathById(id) {
      const parts=[];
      while(id!==0n&&parts.length<128){
        const at=this._entryFor(id);
        if(at<0)break;
        parts.push(this._nameAt(at));
        id=this._u64(at+8);
      }
      return parts.reverse().filter(Boolean).join('/');
    }

    _candidates(query,leaf) {
      let hash=0;
      for(const c of TEXT_ENCODER.encode(leaf))hash=Math.imul(hash,31)+c;
      const matches=[];
      for(let i=this.names[hash&this.mask]-1;i>=0;i=this.nextName[i]-1){
        const at=this.pathStart+i*32;
        if(this._nameAt(at).toLowerCase()!==leaf)continue;
        const id=this._u64(at);
        matches.push({id,full:this._pathById(id)});
      }
      const exact=matches.filter(p=>p.full.toLowerCase()===query);
      return exact.length?exact:matches;
    }
  }
  const TEXT_ENCODER = new TextEncoder();
  root.ShipPrototypeDatabase = ShipPrototypeDatabase;
  root.PrototypeDatabase = PrototypeDatabase;
  if (typeof module !== 'undefined' && module.exports) module.exports = { PrototypeDatabase };
}(typeof globalThis !== 'undefined' ? globalThis : this));
