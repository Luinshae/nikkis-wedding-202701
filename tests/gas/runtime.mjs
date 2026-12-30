// Local execution harness for the exact generated Code.gs; not a Google service emulator claim.
import vm from "node:vm";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  readdirSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { initialState } from "../../src/server/seed.ts";
import { AppError } from "../../src/shared/model.ts";

export function runtime(directory, options = {}) {
  mkdirSync(directory, { recursive: true });
  const file = join(directory, "mock-drive.json");
  let disk = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { properties: {}, files: {}, folders: {} };
  const cache = new Map();
  let holding = false,
    failBeforePointer = false,
    failAfterPointer = false;
  const persist = () => {
    for (const [id, f] of Object.entries(disk.files)) {
      if (f.bytes !== undefined) {
        writeFileSync(
          join(directory, id + ".bin"),
          Buffer.from(f.bytes, "base64"),
        );
        delete f.bytes;
      }
    }
    writeFileSync(file, JSON.stringify(disk));
  };
  const bytes = (f) =>
    f.bytes !== undefined
      ? Buffer.from(f.bytes, "base64")
      : readFileSync(
          join(
            directory,
            Object.keys(disk.files).find((id) => disk.files[id] === f) + ".bin",
          ),
        );
  const blob = (value, type = "application/octet-stream", name = "blob") => {
    const b = Buffer.isBuffer(value)
      ? value
      : Array.isArray(value)
        ? Buffer.from(value.map((n) => n & 255))
        : Buffer.from(value);
    return {
      getBytes: () => [...b].map((n) => (n > 127 ? n - 256 : n)),
      getDataAsString: () => b.toString("utf8"),
      getName: () => name,
      getContentType: () => type,
    };
  };
  const iterator = (values) => ({
    hasNext: () => values.length > 0,
    next: () => values.shift(),
  });
  const getFile = (id) => {
    const f = disk.files[id];
    if (!f) throw new Error("Missing file");
    return {
      getId: () => id,
      getBlob: () => blob(bytes(f), f.type, f.name),
      getName: () => f.name,
      getSize: () => bytes(f).length,
      makeCopy: (folder) => folder.createFile(blob(bytes(f), f.type, f.name)),
      setTrashed: (v) => {
        f.trashed = v;
        persist();
      },
    };
  };
  const getFolder = (id) => {
    if (!disk.folders[id]) throw new Error("Missing folder");
    return {
      getId: () => id,
      createFolder: (name) => newFolder(name, id),
      createFile(value, content, type) {
        const b =
            typeof value === "string" ? blob(content, type, value) : value,
          fid = randomUUID();
        disk.files[fid] = {
          parent: id,
          name: b.getName(),
          type: b.getContentType(),
          bytes: Buffer.from(b.getBytes().map((n) => n & 255)).toString(
            "base64",
          ),
        };
        persist();
        return getFile(fid);
      },
      getFiles: () =>
        iterator(
          Object.keys(disk.files)
            .filter(
              (k) => disk.files[k].parent === id && !disk.files[k].trashed,
            )
            .map(getFile),
        ),
      getFilesByName: (name) =>
        iterator(
          Object.keys(disk.files)
            .filter(
              (k) => disk.files[k].parent === id && disk.files[k].name === name,
            )
            .map(getFile),
        ),
    };
  };
  const newFolder = (name, parent = "") => {
    const id = randomUUID();
    disk.folders[id] = { name, parent };
    persist();
    return getFolder(id);
  };
  const properties = {
    getProperties:()=>({...disk.properties}),
    getProperty: (k) => disk.properties[k] || null,
    setProperty(k, v) {
      if (k === "FAMILY_HEAD" && failBeforePointer) {
        failBeforePointer = false;
        throw new Error("Injected commit failure");
      }
      disk.properties[k] = v;
      persist();
      if (k === "FAMILY_HEAD" && failAfterPointer) {
        failAfterPointer = false;
        throw new Error("Injected lost commit acknowledgement");
      }
      return properties;
    },
    setProperties(values) {
      Object.assign(disk.properties, values);
      persist();
      return properties;
    },
    deleteProperty(k) {
      delete disk.properties[k];
      persist();
    },
  };
  const cacheObject = {
    get: (k) => {
      const v = cache.get(k);
      return v && v.expires > Date.now() ? v.value : null;
    },
    put(k, v, seconds = 600) {
      cache.set(k, { value: v, expires: Date.now() + seconds * 1000 });
    },
    getAll: (keys) =>
      Object.fromEntries(
        keys.map((k) => [k, cacheObject.get(k)]).filter(([, v]) => v !== null),
      ),
    putAll(values, sec) {
      for (const [k, v] of Object.entries(values)) cacheObject.put(k, v, sec);
    },
  };
  const context = vm.createContext({
    console,
    Date,
    Intl,
    Utilities: {
      getUuid: randomUUID,
      DigestAlgorithm: { SHA_256: "sha256" },
      Charset: { UTF_8: "utf8" },
      computeDigest: (_a, v) =>
        [...createHash("sha256").update(v).digest()].map((n) =>
          n > 127 ? n - 256 : n,
        ),
      newBlob: blob,
      base64Decode: (s) =>
        [...Buffer.from(s, "base64")].map((n) => (n > 127 ? n - 256 : n)),
      base64Encode: (b) =>
        Buffer.from(b.map((n) => n & 255)).toString("base64"),
    },
    PropertiesService: { getScriptProperties: () => properties },
    DriveApp: {
      createFolder: newFolder,
      getFileById: getFile,
      getFolderById: getFolder,
    },
    CacheService: { getScriptCache: () => cacheObject },
    LockService: {
      getScriptLock: () => ({
        tryLock() {
          if (holding) return false;
          holding = true;
          return true;
        },
        releaseLock() {
          holding = false;
        },
      }),
    },
    ScriptApp: {
      getService: () => ({
        getUrl: () =>
          options.url || "https://script.google.com/macros/s/TEST/exec",
      }),
      getScriptId: () => options.appKey || "gas-local-test",
    },
    Logger: { log: () => {} },
    Session: {
      getActiveUser: () => ({ getEmail: () => options.activeEmail || "" }),
      getEffectiveUser: () => ({ getEmail: () => options.effectiveEmail || "owner@example.invalid" }),
    },
    HtmlService: {
      createHtmlOutput: (content) => {
        const output = { getContent: () => content,
          setTitle: () => output, addMetaTag: () => output };
        return output;
      },
      createHtmlOutputFromFile: (name) => ({
        getContent: () =>
          readFileSync(resolve("gas-dist", name + ".html"), "utf8"),
      }),
    },
  });
  vm.runInContext(readFileSync("gas-dist/Code.gs", "utf8"), context, {
    filename: "Code.gs",
  });
  const head = () => {
    const value = disk.properties.FAMILY_HEAD;
    const pointer = value.startsWith('{') ? JSON.parse(value) : {file:value,logins:[]};
    const env = JSON.parse(getFile(pointer.file).getBlob().getDataAsString());
    for (const login of pointer.logins) {
      Object.assign(env.invites[login.invite], {used:true,claim:login.key});
      env.sessions[login.key] = login.session;
      env.state.logs.unshift(login.log);
      env.state.revision++;
    }
    return env;
  };
  const replace = (env) => {
    const folder = getFolder(disk.properties.FAMILY_DATA_FOLDER);
    properties.setProperty(
      "FAMILY_HEAD",
      folder
        .createFile(
          blob(JSON.stringify(env), "application/json", "test-state.json"),
        )
        .getId(),
    );
  };
  const call = (req) =>
    JSON.parse(
      JSON.stringify(context.familyRpc(JSON.parse(JSON.stringify(req)))),
    );
  return {
    directory,
    call,
    head,
    replace,
    context,
    properties,
    disk,
    clearCache: () => cache.clear(),
    injectCommitFailure: () => (failBeforePointer = true),
    injectLostCommitReply: () => (failAfterPointer = true),
    lock: () => (holding = true),
    unlock: () => (holding = false),
    setup() {
      context.setupFamilyEvent_();
    },
    ownerInvite() {
      return context.createOwnerInvite_();
    },
    setMode(mode) {
      const e = head();
      e.mode = mode;
      e.state = initialState(mode);
      replace(e);
    },
  };
}
export class GasTestStore {
  constructor(directory, mode) {
    this.directory = directory;
    this.mode = mode;
    this.rt = runtime(directory);
    if (!this.rt.properties.getProperty("FAMILY_HEAD")) {
      this.rt.setup();
      this.rt.setMode(mode);
    }
    if (this.rt.head().mode !== mode) throw new Error("mode mismatch");
  }
  close() {}
  read() {
    return this.rt.head().state;
  }
  transaction(fn) {
    return fn();
  }
  save(state) {
    const e = this.rt.head();
    e.state = state;
    e.state.revision++;
    this.rt.replace(e);
  }
  session(person, source = "test") {
    const value = (randomUUID() + randomUUID()).replaceAll("-", ""),
      csrf = value,
      expires = Date.now() + 72 * 3600000,
      e = this.rt.head();
    e.sessions[createHash("sha256").update(value).digest("hex")] = {
      person,
      csrf,
      expires,
      source,
    };
    this.rt.replace(e);
    return { value, csrf, expires };
  }
  unwrap(r) {
    if (!r.ok) throw new AppError(r.status, r.error, r.code);
    return r.result;
  }
  as(name, path, method = "GET", body) {
    return this.unwrap(
      this.rt.call({ path, method, token: this.session(name).value, body }),
    );
  }
  command(name, c) {
    return this.as(name, "/api/commands", "POST", c);
  }
  snapshot(name) {
    return this.as(name, "/api/state");
  }
  invite(name, by) {
    return this.as(by, "/api/invites", "POST", { name });
  }
  revoke(name, by) {
    return this.as(by, "/api/invites/revoke", "POST", { name });
  }
  redeem(code) {
    const value = (randomUUID() + randomUUID()).replaceAll("-", "");
    this.unwrap(
      this.rt.call({
        path: "/api/auth/invite",
        method: "POST",
        body: { code, credential: value },
      }),
    );
    return { value };
  }
  authenticate(value) {
    const s = this.unwrap(this.rt.call({ path: "/api/session", token: value }));
    return {
      ...s,
      person: this.rt.head().state.people.find((p) => p.name === s.person),
    };
  }
}
